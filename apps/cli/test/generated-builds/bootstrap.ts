import { expect } from "bun:test";
import path from "node:path";
import { parseEnv } from "node:util";

import { SQL } from "bun";
import { execa } from "execa";
import fs from "fs-extra";

import { commandTimeoutMs, dropDatabaseLogin, runCommand } from "./harness";
import type { SelectedBuildSample } from "./samples";

/**
 * Runs `bootstrap` the way a fresh clone does: no `.env` files, an empty database whose time
 * zone is not UTC. Checks that every app gets its `.env`, the database is switched to UTC, the
 * schema is pushed, and a rerun keeps the `.env` files.
 * Needs BTS_POSTGRES_URL, a connection that may create databases; skipped without it unless
 * BTS_REQUIRE_POSTGRES=1.
 */
export async function bootAndValidateBootstrap(sample: SelectedBuildSample, projectDir: string) {
  if (!sample.checks.includes("bootstrap")) return;
  const adminUrl = process.env.BTS_POSTGRES_URL;
  if (!adminUrl) {
    // The pre-push hook sets BTS_REQUIRE_POSTGRES: there, a missing database fails the run.
    if (process.env.BTS_REQUIRE_POSTGRES === "1") {
      throw new Error(`[${sample.name}] bootstrap needs BTS_POSTGRES_URL`);
    }
    console.warn(`[${sample.name}] bootstrap skipped: set BTS_POSTGRES_URL to run it`);
    return;
  }

  const databaseName = `bts_bootstrap_${sample.name.replaceAll("-", "_")}_${Date.now()}`;
  const admin = new SQL(adminUrl);
  await admin.unsafe(`CREATE DATABASE "${databaseName}"`);
  await admin.unsafe(`ALTER DATABASE "${databaseName}" SET timezone TO 'America/New_York'`);
  const databaseUrl = new URL(adminUrl);
  databaseUrl.pathname = `/${databaseName}`;

  const apps = (await fs.readdir(path.join(projectDir, "apps"))).map((app) =>
    path.join(projectDir, "apps", app),
  );
  const withExample = [];
  for (const app of apps) {
    if (!(await fs.pathExists(path.join(app, ".env.example")))) continue;
    withExample.push(app);
    await fs.remove(path.join(app, ".env"));
  }
  expect(withExample.length).toBeGreaterThan(0);

  const bootstrap = () =>
    runCommand(sample.name, projectDir, sample.packageManager, [
      "run",
      "bootstrap",
      ...(sample.packageManager === "npm" ? ["--"] : []),
      databaseUrl.toString(),
    ]);

  let db: SQL | undefined;
  let login: string | undefined;
  try {
    await bootstrap();
    const envFiles = new Map<string, string>();
    for (const app of withExample) {
      envFiles.set(app, await fs.readFile(path.join(app, ".env"), "utf8"));
    }
    const server = parseEnv(envFiles.get(path.join(projectDir, "apps/server")) ?? "");
    if (server.DATABASE_OWNER_URL === undefined) {
      expect(server.DATABASE_URL).toBe(databaseUrl.toString());
    } else {
      // Row-level security: migrations run as the owner, the app as its own login on the same
      // database, made by db:push with the password bootstrap wrote.
      expect(server.DATABASE_OWNER_URL).toBe(databaseUrl.toString());
      const appUrl = new URL(server.DATABASE_URL ?? "");
      login = appUrl.username;
      expect(login).toBe(`${databaseName}_server`);
      expect(`${appUrl.host}${appUrl.pathname}`).toBe(`${databaseUrl.host}${databaseUrl.pathname}`);
      const app = new SQL(appUrl.toString());
      try {
        expect((await app`SELECT count(*)::int AS users FROM "user"`)[0].users).toBe(0);
      } finally {
        await app.close();
      }
    }
    expect(server.BETTER_AUTH_SECRET?.length).toBeGreaterThanOrEqual(32);
    expect(server.CORS_ORIGIN).toStartWith("http://localhost:");

    db = new SQL(databaseUrl.toString());
    const [{ TimeZone }] = await db`SHOW timezone`;
    expect(TimeZone).toBe("UTC");
    const tables = await db`
      SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`;
    expect(tables.map((row: { table_name: string }) => row.table_name)).toContain("user");
    await db.close();
    db = undefined;

    await bootstrap();
    for (const [app, content] of envFiles) {
      expect(await fs.readFile(path.join(app, ".env"), "utf8")).toBe(content);
    }
  } finally {
    await db?.close();
    await admin.unsafe(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
    await dropDatabaseLogin(admin, login);
    await admin.close();
  }
}

/**
 * Runs `verify:fresh` the way CI runs it on a clean checkout: no `.env` files and no local
 * database yet. It installs from the lockfile, bootstraps and runs every check in order, and
 * must pass on the generated project.
 */
export async function validateVerifyFresh(sample: SelectedBuildSample, projectDir: string) {
  if (!sample.checks.includes("verify-fresh")) return;
  for (const app of await fs.readdir(path.join(projectDir, "apps"))) {
    await fs.remove(path.join(projectDir, "apps", app, ".env"));
  }
  for (const file of await fs.readdir(projectDir)) {
    if (file === "local.db" || file.startsWith("local.db-")) {
      await fs.remove(path.join(projectDir, file));
    }
  }
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => entry[0] !== "NODE_ENV" && entry[1] !== undefined,
    ),
  );
  const result = await execa(sample.packageManager, ["run", "verify:fresh"], {
    cwd: projectDir,
    all: true,
    reject: false,
    timeout: commandTimeoutMs,
    extendEnv: false,
    env: { ...env, CI: "1", BTS_TELEMETRY: "0", HUSKY: "0" },
  });
  expect(result.exitCode, result.all).toBe(0);
  expect(result.all).toContain("verify:fresh passed");
  expect(
    parseEnv(await fs.readFile(path.join(projectDir, "apps/server/.env"), "utf8")).DATABASE_URL,
  ).toBeTruthy();
}
