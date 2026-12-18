import { expect } from "bun:test";
import path from "node:path";
import { parseEnv } from "node:util";

import { SQL } from "bun";
import { execa } from "execa";
import fs from "fs-extra";
import { z } from "zod";

import {
  commandTimeoutMs,
  dropDatabaseLogin,
  fetchWhenReady,
  getAvailablePort,
  pointEnvAtDatabase,
  runCommand,
} from "./harness";
import type { SelectedBuildSample } from "./samples";

const PASSWORD = "Generated-access-password-2026";

/** A browser session: a cookie jar whose requests carry the origin of the app they come from. */
class Visitor {
  private readonly cookies = new Map<string, string>();

  constructor(
    private readonly server: string,
    private readonly pageOrigin: string,
  ) {}

  private headers(origin: string) {
    return {
      "content-type": "application/json",
      origin,
      cookie: [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; "),
    };
  }

  async auth(endpoint: string, body?: Record<string, string>, origin = this.pageOrigin) {
    const response = await fetch(`${this.server}/api/auth${endpoint}`, {
      method: body === undefined ? "GET" : "POST",
      headers: this.headers(origin),
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(";")[0]!;
      const separator = pair.indexOf("=");
      this.cookies.set(pair.slice(0, separator), pair.slice(separator + 1));
    }
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  }

  /** Calls a tRPC query and unwraps its response envelope. */
  async call(procedure: string, origin = this.pageOrigin) {
    const response = await fetch(`${this.server}/trpc/${procedure}`, {
      headers: this.headers(origin),
      signal: AbortSignal.timeout(10_000),
    });
    const text = await response.text();
    const envelope = z
      .object({ result: z.object({ data: z.unknown() }) })
      .safeParse(text ? JSON.parse(text) : null);
    return {
      status: response.status,
      data: envelope.success ? envelope.data.result.data : undefined,
    };
  }
}

const userSchema = z.object({ user: z.object({ role: z.string().nullish() }) });
const idSchema = z.object({ id: z.string() });
const projectsSchema = z.array(
  z.object({ id: z.string(), name: z.string(), organizationId: z.string() }),
);
const billingSchema = z.object({ canManage: z.boolean() });

/**
 * Adds what the access check needs before typecheck and build: a `tenantTable` in the schema and
 * a `projects` route that reads it through `ctx.withTenant`, with no organization filter of its own.
 */
export async function writeAccessFixture(sample: SelectedBuildSample, projectDir: string) {
  if (!sample.checks.includes("access-runtime")) return;
  const scope = `@${path.basename(projectDir)}`;
  const schemaDir = path.join(projectDir, "packages/db/src/schema");
  await fs.writeFile(
    path.join(schemaDir, "project.ts"),
    [
      'import { text } from "drizzle-orm/pg-core";',
      "",
      'import { tenantTable } from "../tenant";',
      "",
      'export const project = tenantTable("project", {',
      '  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),',
      '  name: text("name").notNull(),',
      "});",
      "",
    ].join("\n"),
  );
  await fs.appendFile(path.join(schemaDir, "index.ts"), 'export * from "./project";\n');

  const routerFile = path.join(projectDir, "packages/api/src/routers/index.ts");
  const router = await fs.readFile(routerFile, "utf8");
  const anchor = "export const appRouter = router({";
  expect(router).toContain(anchor);
  await fs.writeFile(
    routerFile,
    `import { project } from "${scope}/db/schema/project";\n${router.replace(
      anchor,
      `${anchor}\n  projects: orgProcedure.query(({ ctx }) => ctx.withTenant((tx) => tx.select().from(project))),`,
    )}`,
  );
}

const membershipSchema = z.array(
  z.object({ role: z.string(), inherit_option: z.boolean(), set_option: z.boolean() }),
);

/** The Postgres error a query fails with, or undefined when it succeeds. */
async function errorCode(query: () => Promise<unknown>) {
  try {
    await query();
    return undefined;
  } catch (error) {
    return z.object({ errno: z.string() }).parse(error).errno;
  }
}

/**
 * The server's login (`db:rls`) holds no rights of its own on tenant tables and may switch only
 * to `app_tenant` and `app_system`: a catalog check of its attributes and grants, then the same
 * as an attacker with its connection would try it.
 */
async function expectLoginConfined(owner: SQL, login: { name: string; url: string }) {
  const [attributes] = await owner`
    SELECT rolsuper, rolbypassrls, rolinherit, rolcreaterole, rolcreatedb
    FROM pg_roles WHERE rolname = ${login.name}`;
  expect(attributes).toEqual({
    rolsuper: false,
    rolbypassrls: false,
    rolinherit: false,
    rolcreaterole: false,
    rolcreatedb: false,
  });
  const memberships = membershipSchema.parse(
    await owner`
      SELECT r.rolname AS role, m.inherit_option, m.set_option
      FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.roleid
      WHERE m.member = to_regrole(${login.name}) ORDER BY r.rolname`,
  );
  expect(memberships).toEqual([
    { role: "app_system", inherit_option: false, set_option: true },
    { role: "app_tenant", inherit_option: false, set_option: true },
  ]);
  const [{ forced }] = await owner`
    SELECT relforcerowsecurity AS forced FROM pg_class WHERE relname = 'project'`;
  expect(forced).toBe(true);

  const app = new SQL({ url: login.url, max: 1 });
  try {
    // Outside withTenant and withSystem a tenant table is closed, not merely filtered.
    expect(await errorCode(() => app`SELECT id FROM project`)).toBe("42501");
    expect((await app`SELECT count(*)::int AS users FROM "user"`)[0].users).toBeGreaterThan(0);
    // The owner's role, and any role it was not granted, are out of reach.
    const ownerName = z.string().parse((await owner`SELECT current_user AS name`)[0].name);
    expect(await errorCode(() => app.unsafe(`SET ROLE "${ownerName}"`))).toBe("42501");
    expect(await errorCode(() => app.unsafe("SET ROLE pg_read_all_data"))).toBe("42501");
    // A tenant transaction with no organization sees nothing; a system one sees every row.
    const tenantRows = await app.begin(async (tx) => {
      await tx.unsafe("SET LOCAL ROLE app_tenant");
      return tx`SELECT id FROM project`;
    });
    expect(tenantRows.length).toBe(0);
    const systemRows = await app.begin(async (tx) => {
      await tx.unsafe("SET LOCAL ROLE app_system");
      return tx`SELECT id FROM project ORDER BY id`;
    });
    expect(systemRows.map((row: { id: string }) => row.id)).toEqual(["p-acme", "p-globex"]);
  } finally {
    await app.close();
  }
}

/**
 * Boots a generated multi-app project on Postgres and checks user types, app access and
 * row-level security: a type kept out of an app cannot sign in there and its session reads as
 * signed out there, custom roles work with the admin plugin, organization permissions separate
 * owners from members, and `ctx.withTenant` only returns the active organization's rows. The
 * server connects as its own login, which may switch only to `app_tenant` and `app_system` and
 * cannot read tenant tables outside them.
 * Needs BTS_POSTGRES_URL, a connection that may create databases; skipped without it unless
 * BTS_REQUIRE_POSTGRES=1.
 */
export async function bootAndValidateAccessRuntime(
  sample: SelectedBuildSample,
  projectDir: string,
) {
  if (!sample.checks.includes("access-runtime")) return;
  const adminUrl = process.env.BTS_POSTGRES_URL;
  if (!adminUrl) {
    // The pre-push hook sets BTS_REQUIRE_POSTGRES: there, a missing database fails the run.
    if (process.env.BTS_REQUIRE_POSTGRES === "1") {
      throw new Error(`[${sample.name}] access-runtime needs BTS_POSTGRES_URL`);
    }
    console.warn(`[${sample.name}] access-runtime skipped: set BTS_POSTGRES_URL to run it`);
    return;
  }

  const databaseName = `bts_${sample.name.replaceAll("-", "_")}_${Date.now()}`;
  const admin = new SQL(adminUrl);
  await admin.unsafe(`CREATE DATABASE "${databaseName}"`);
  const databaseUrl = new URL(adminUrl);
  databaseUrl.pathname = `/${databaseName}`;
  const db = new SQL(databaseUrl.toString());

  const appDir = path.join(projectDir, "apps/server");
  const envFile = path.join(appDir, ".env");
  const envText = await fs.readFile(envFile, "utf8");
  const pointed = pointEnvAtDatabase(envText, databaseUrl);
  // Row-level security samples connect as their own login, which db:push creates.
  const login = z.object({ name: z.string(), url: z.string() }).parse(pointed.login);
  await fs.writeFile(envFile, pointed.envText);
  const env = parseEnv(envText);
  const webOrigin = z.string().parse(env.CORS_ORIGIN);
  const adminAppOrigin = z
    .string()
    .regex(/^admin=/)
    .parse(env.APP_ORIGINS)
    .slice("admin=".length);

  await runCommand(sample.name, path.join(projectDir, "packages/db"), sample.packageManager, [
    "run",
    "db:push",
  ]);

  const port = await getAvailablePort();
  const server = `http://127.0.0.1:${port}`;
  const runtime = execa(sample.packageManager, ["run", "start"], {
    cwd: appDir,
    all: true,
    reject: false,
    timeout: commandTimeoutMs,
    killDescendants: true,
    env: { ...process.env, BETTER_AUTH_URL: server, HOST: "127.0.0.1", PORT: String(port) },
  });
  const signUp = async (name: string) => {
    const visitor = new Visitor(server, webOrigin);
    const result = await visitor.auth("/sign-up/email", {
      email: `${name}@example.test`,
      password: PASSWORD,
      name,
    });
    expect(result.status, `sign up ${name}`).toBe(200);
    return { visitor, role: userSchema.parse(result.body).user.role };
  };
  const signIn = async (name: string, origin: string) => {
    const visitor = new Visitor(server, origin);
    const result = await visitor.auth("/sign-in/email", {
      email: `${name}@example.test`,
      password: PASSWORD,
    });
    return { visitor, status: result.status };
  };
  const setRole = (name: string, role: string) =>
    db`UPDATE "user" SET role = ${role} WHERE email = ${`${name}@example.test`}`;

  try {
    expect((await fetchWhenReady(`${server}/api/auth/ok`))?.status).toBe(200);

    // "user" may only use the web app; new sign-ups get it.
    const alice = await signUp("alice");
    expect(alice.role).toBe("user");
    expect((await signIn("alice", adminAppOrigin)).status).toBe(403);
    expect((await alice.visitor.auth("/get-session")).body).not.toBeNull();
    expect((await alice.visitor.auth("/get-session", undefined, adminAppOrigin)).body).toBeNull();
    expect((await alice.visitor.call("privateData")).status).toBe(200);
    expect((await alice.visitor.call("privateData", adminAppOrigin)).status).toBe(401);

    // "vendor" may use both apps without admin rights; "admin" may use every app.
    await signUp("victor");
    await setRole("victor", "vendor");
    const victor = await signIn("victor", adminAppOrigin);
    expect(victor.status).toBe(200);
    expect((await victor.visitor.call("adminData")).status).toBe(403);
    expect((await victor.visitor.auth("/admin/list-users?limit=1")).status).toBe(403);
    await signUp("root");
    await setRole("root", "admin");
    const root = await signIn("root", adminAppOrigin);
    expect(root.status).toBe(200);
    expect((await root.visitor.call("adminData")).status).toBe(200);
    expect((await root.visitor.auth("/admin/list-users?limit=1")).status).toBe(200);

    // Organization permissions: the owner manages billing, a member cannot view it.
    const acme = await alice.visitor.auth("/organization/create", { name: "Acme", slug: "acme" });
    expect(acme.status).toBe(200);
    const acmeId = idSchema.parse(acme.body).id;
    expect(billingSchema.parse((await alice.visitor.call("billing")).data).canManage).toBe(true);
    const bob = await signUp("bob");
    const globex = await bob.visitor.auth("/organization/create", {
      name: "Globex",
      slug: "globex",
    });
    const globexId = idSchema.parse(globex.body).id;
    await db`INSERT INTO member (id, organization_id, user_id, role, created_at)
      SELECT 'member-bob', ${acmeId}, id, 'member', now() FROM "user" WHERE email = 'bob@example.test'`;
    const bobInAcme = await signIn("bob", webOrigin);
    await bobInAcme.visitor.auth("/organization/set-active", { organizationId: acmeId });
    expect((await bobInAcme.visitor.call("activeOrganization")).status).toBe(200);
    expect((await bobInAcme.visitor.call("billing")).status).toBe(403);

    // Row-level security binds the owner too: each row goes in under its own organization.
    for (const [id, name, organizationId] of [
      ["p-acme", "Acme project", acmeId],
      ["p-globex", "Globex project", globexId],
    ]) {
      await db.begin(async (tx) => {
        await tx`SELECT set_config('app.organization_id', ${organizationId}, true)`;
        await tx`INSERT INTO project (id, name) VALUES (${id}, ${name})`;
      });
    }
    expect((await db`SELECT id FROM project`).length).toBe(0);
    await expectLoginConfined(db, login);

    // The route has no organization filter, the database supplies it.
    const aliceProjects = projectsSchema.parse((await alice.visitor.call("projects")).data);
    expect(aliceProjects).toEqual([{ id: "p-acme", name: "Acme project", organizationId: acmeId }]);
    const bobProjects = projectsSchema.parse((await bob.visitor.call("projects")).data);
    expect(bobProjects.map((row) => row.organizationId)).toEqual([globexId]);
    expect(bobProjects.map((row) => row.name)).toEqual(["Globex project"]);
  } catch (error) {
    runtime.kill("SIGTERM");
    const result = await runtime;
    throw new Error(`Access runtime failed:\n${result.all}`, { cause: error });
  } finally {
    runtime.kill("SIGTERM");
    await runtime;
    await db.close();
    await admin.unsafe(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
    await dropDatabaseLogin(admin, login.name);
    await admin.close();
  }
}
