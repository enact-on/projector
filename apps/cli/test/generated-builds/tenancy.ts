import { Database } from "bun:sqlite";
import { expect } from "bun:test";
import path from "node:path";
import { parseEnv } from "node:util";

import { execa } from "execa";
import fs from "fs-extra";
import { z } from "zod";

import { commandTimeoutMs, fetchWhenReady, getAvailablePort, runCommand } from "./harness";
import type { SelectedBuildSample } from "./samples";

const PASSWORD = "Generated-tenancy-password-2026";

/** A signed-in browser: a cookie jar that sends the app's origin like a real page would. */
class Visitor {
  private readonly cookies = new Map<string, string>();

  constructor(
    private readonly authOrigin: string,
    private readonly pageOrigin: string,
    private readonly api: "trpc" | "orpc",
    private readonly rpcBase: string,
  ) {}

  private headers() {
    return {
      "content-type": "application/json",
      origin: this.pageOrigin,
      cookie: [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; "),
    };
  }

  async auth(endpoint: string, body?: Record<string, string>) {
    const response = await fetch(`${this.authOrigin}/api/auth${endpoint}`, {
      method: body === undefined ? "GET" : "POST",
      headers: this.headers(),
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
    return { status: response.status, body: text ? (JSON.parse(text) as unknown) : null };
  }

  /** Calls a query procedure and unwraps the tRPC or oRPC response envelope. */
  async call(procedure: string) {
    const url = `${this.rpcBase}/${procedure}`;
    const signal = AbortSignal.timeout(10_000);
    const response =
      this.api === "trpc"
        ? await fetch(url, { headers: this.headers(), signal })
        : await fetch(url, {
            method: "POST",
            headers: this.headers(),
            body: JSON.stringify({ json: null }),
            signal,
          });
    const text = await response.text();
    const body = text ? JSON.parse(text) : null;
    const envelope =
      this.api === "trpc"
        ? z.object({ result: z.object({ data: z.unknown() }) }).safeParse(body)
        : z.object({ json: z.unknown() }).safeParse(body);
    const data = !envelope.success
      ? undefined
      : "result" in envelope.data
        ? envelope.data.result.data
        : envelope.data.json;
    return { status: response.status, data };
  }
}

const idSchema = z.object({ id: z.string() });
const sessionSchema = z.object({
  session: z.object({ activeOrganizationId: z.string().nullish() }),
});

/**
 * Boots a generated app with the organization and admin addons and checks that the generated
 * `orgProcedure` and `adminProcedure` keep tenants and roles apart at runtime: anonymous and
 * unaffiliated callers are refused, members see only their active organization with their role,
 * and a member removed from an organization loses access from every session, including sessions
 * that still name the organization as active.
 */
export async function bootAndValidateTenancyRuntime(
  sample: SelectedBuildSample,
  projectDir: string,
) {
  if (!sample.checks.includes("tenancy-runtime")) return;
  const { api, backend, addons = [] } = sample.config;
  if (api !== "trpc" && api !== "orpc") throw new Error("tenancy-runtime needs tRPC or oRPC");
  const fullstack = backend === "self";
  const appDir = path.join(projectDir, "apps", fullstack ? "web" : "server");

  // Run the package script directly: with Turborepo the root `db:push` is an interactive task.
  await runCommand(sample.name, path.join(projectDir, "packages/db"), sample.packageManager, [
    "run",
    "db:push",
  ]);
  const env = parseEnv(await fs.readFile(path.join(appDir, ".env"), "utf8"));
  const databaseUrl = z.string().startsWith("file:").parse(env.DATABASE_URL);
  const databaseFile = path.resolve(appDir, databaseUrl.slice("file:".length));

  const port = await getAvailablePort();
  const origin = `http://127.0.0.1:${port}`;
  const pageOrigin = fullstack ? origin : z.string().parse(env.CORS_ORIGIN);
  const runtime = execa(
    fullstack ? "node" : sample.packageManager,
    fullstack ? [".output/server/index.mjs"] : ["run", "start"],
    {
      cwd: appDir,
      all: true,
      reject: false,
      timeout: commandTimeoutMs,
      killDescendants: true,
      env: { ...process.env, BETTER_AUTH_URL: origin, HOST: "127.0.0.1", PORT: String(port) },
    },
  );
  const rpcBase = fullstack
    ? `${origin}/api/${api === "trpc" ? "trpc" : "rpc"}`
    : `${origin}/${api === "trpc" ? "trpc" : "rpc"}`;
  const visitor = () => new Visitor(origin, pageOrigin, api, rpcBase);
  const signUp = async (email: string) => {
    const user = visitor();
    const result = await user.auth("/sign-up/email", { email, password: PASSWORD, name: email });
    expect(result.status, `sign up ${email}`).toBe(200);
    return user;
  };

  try {
    expect((await fetchWhenReady(`${origin}/api/auth/ok`))?.status).toBe(200);
    const anonymous = visitor();
    const alice = await signUp("alice@acme.test");
    const bob = await signUp("bob@globex.test");

    if (addons.includes("auth-admin")) {
      const admin = await signUp("admin@example.test");
      const database = new Database(databaseFile);
      try {
        database.run(`UPDATE "user" SET "role" = 'admin' WHERE "email" = ?`, [
          "admin@example.test",
        ]);
      } finally {
        database.close();
      }
      const adminData = await admin.call("adminData");
      expect(adminData.status).toBe(200);
      expect(adminData.data).toMatchObject({ message: "This is admin-only" });
      expect((await alice.call("adminData")).status).toBe(403);
      expect((await anonymous.call("adminData")).status).toBe(401);
    }

    if (addons.includes("auth-organization")) {
      expect((await anonymous.call("activeOrganization")).status).toBe(401);
      expect((await alice.call("activeOrganization")).status).toBe(403);

      const acme = await alice.auth("/organization/create", { name: "Acme", slug: "acme" });
      const globex = await bob.auth("/organization/create", { name: "Globex", slug: "globex" });
      expect([acme.status, globex.status]).toEqual([200, 200]);
      const acmeId = idSchema.parse(acme.body).id;
      const globexId = idSchema.parse(globex.body).id;

      const owner = await alice.call("activeOrganization");
      expect(owner.status).toBe(200);
      expect(owner.data).toEqual({ id: acmeId, role: "owner", canManage: true });

      // An outsider cannot select another tenant; Better Auth then clears the active organization.
      expect(
        (await bob.auth("/organization/set-active", { organizationId: acmeId })).status,
      ).toBeGreaterThanOrEqual(400);
      expect((await bob.call("activeOrganization")).status).toBe(403);
      await bob.auth("/organization/set-active", { organizationId: globexId });
      expect((await bob.call("activeOrganization")).data).toMatchObject({ id: globexId });

      // Bob joins Acme as a member from a second session.
      const invitation = await alice.auth("/organization/invite-member", {
        email: "bob@globex.test",
        role: "member",
        organizationId: acmeId,
      });
      expect(invitation.status).toBe(200);
      const bobElsewhere = visitor();
      expect(
        (
          await bobElsewhere.auth("/sign-in/email", {
            email: "bob@globex.test",
            password: PASSWORD,
          })
        ).status,
      ).toBe(200);
      expect(
        (
          await bobElsewhere.auth("/organization/accept-invitation", {
            invitationId: idSchema.parse(invitation.body).id,
          })
        ).status,
      ).toBe(200);
      await bobElsewhere.auth("/organization/set-active", { organizationId: acmeId });
      expect((await bobElsewhere.call("activeOrganization")).data).toEqual({
        id: acmeId,
        role: "member",
        canManage: false,
      });

      // Removed members keep the organization active in their other sessions; the guard must not.
      expect(
        (
          await alice.auth("/organization/remove-member", {
            memberIdOrEmail: "bob@globex.test",
            organizationId: acmeId,
          })
        ).status,
      ).toBe(200);
      const staleSession = sessionSchema.parse((await bobElsewhere.auth("/get-session")).body);
      expect(staleSession.session.activeOrganizationId).toBe(acmeId);
      expect((await bobElsewhere.call("activeOrganization")).status).toBe(403);
    }
  } catch (error) {
    runtime.kill("SIGTERM");
    const result = await runtime;
    throw new Error(`Tenancy runtime failed:\n${result.all}`, { cause: error });
  } finally {
    runtime.kill("SIGTERM");
    await runtime;
  }
}
