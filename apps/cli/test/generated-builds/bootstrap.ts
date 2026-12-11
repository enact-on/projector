import { expect } from "bun:test";
import path from "node:path";
import { parseEnv } from "node:util";

import { SQL } from "bun";
import fs from "fs-extra";

import { runCommand } from "./harness";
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
  try {
    await bootstrap();
    const envFiles = new Map<string, string>();
    for (const app of withExample) {
      envFiles.set(app, await fs.readFile(path.join(app, ".env"), "utf8"));
    }
    const server = parseEnv(envFiles.get(path.join(projectDir, "apps/server")) ?? "");
    expect(server.DATABASE_URL).toBe(databaseUrl.toString());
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
    await admin.close();
  }
}
