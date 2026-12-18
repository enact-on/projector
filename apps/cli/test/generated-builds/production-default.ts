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

/** Better Auth caps email sign-in at 3 requests per 10 seconds once rate limiting is on. */
const SIGN_IN_ATTEMPTS = 6;

/**
 * Starts the built API server the way a deployment that forgot NODE_ENV does: no NODE_ENV in
 * the process environment or in `.env`. Development-only behaviour must stay off, so Better
 * Auth's rate limits answer repeated failed sign-ins with 429.
 * Needs BTS_POSTGRES_URL, a connection that may create databases; skipped without it unless
 * BTS_REQUIRE_POSTGRES=1.
 */
export async function bootAndValidateProductionDefault(
  sample: SelectedBuildSample,
  projectDir: string,
) {
  if (!sample.checks.includes("production-default")) return;
  const adminUrl = process.env.BTS_POSTGRES_URL;
  if (!adminUrl) {
    // The pre-push hook sets BTS_REQUIRE_POSTGRES: there, a missing database fails the run.
    if (process.env.BTS_REQUIRE_POSTGRES === "1") {
      throw new Error(`[${sample.name}] production-default needs BTS_POSTGRES_URL`);
    }
    console.warn(`[${sample.name}] production-default skipped: set BTS_POSTGRES_URL to run it`);
    return;
  }

  const databaseName = `bts_prod_${sample.name.replaceAll("-", "_")}_${Date.now()}`;
  const admin = new SQL(adminUrl);
  await admin.unsafe(`CREATE DATABASE "${databaseName}"`);
  const databaseUrl = new URL(adminUrl);
  databaseUrl.pathname = `/${databaseName}`;

  const appDir = path.join(projectDir, "apps/server");
  const envFile = path.join(appDir, ".env");
  const envText = await fs.readFile(envFile, "utf8");
  const pointed = pointEnvAtDatabase(envText, databaseUrl);
  // The deployment's environment: the same values, but nothing names it.
  await fs.writeFile(envFile, pointed.envText.replace(/^NODE_ENV=.*\r?\n?/m, ""));
  const webOrigin = z.string().parse(parseEnv(envText).CORS_ORIGIN);
  const processEnv = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => entry[0] !== "NODE_ENV" && entry[1] !== undefined,
    ),
  );

  let runtime: ReturnType<typeof execa> | undefined;
  try {
    await runCommand(sample.name, path.join(projectDir, "packages/db"), sample.packageManager, [
      "run",
      "db:push",
    ]);
    const port = await getAvailablePort();
    const server = `http://127.0.0.1:${port}`;
    runtime = execa(sample.packageManager, ["run", "start"], {
      cwd: appDir,
      all: true,
      reject: false,
      timeout: commandTimeoutMs,
      killDescendants: true,
      extendEnv: false,
      env: { ...processEnv, BETTER_AUTH_URL: server, HOST: "127.0.0.1", PORT: String(port) },
    });
    expect((await fetchWhenReady(`${server}/api/auth/ok`))?.status).toBe(200);

    const statuses: number[] = [];
    for (let attempt = 0; attempt < SIGN_IN_ATTEMPTS; attempt++) {
      const response = await fetch(`${server}/api/auth/sign-in/email`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: webOrigin },
        body: JSON.stringify({ email: "nobody@example.test", password: "wrong-password-123" }),
        signal: AbortSignal.timeout(10_000),
      });
      statuses.push(response.status);
      await response.body?.cancel();
    }
    expect(statuses, "failed sign-ins without NODE_ENV").toContain(429);
  } catch (error) {
    runtime?.kill("SIGTERM");
    const result = await runtime;
    throw new Error(`Production default failed:\n${result?.all ?? ""}`, { cause: error });
  } finally {
    runtime?.kill("SIGTERM");
    await runtime;
    await fs.writeFile(envFile, envText);
    await admin.unsafe(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
    await dropDatabaseLogin(admin, pointed.login?.name);
    await admin.close();
  }
}
