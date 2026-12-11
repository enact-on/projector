/**
 * Pre-push hook (lefthook): when a push changes templates or generator code, installs and builds
 * the generated-project samples that cover the most options and checks. Postgres is required:
 * BTS_POSTGRES_URL must be set in the repo's root `.env` (see `.env.example`).
 *
 *   bun scripts/pre-push-samples.ts         as the hook runs it (reads the pushed refs on stdin)
 *   bun scripts/pre-push-samples.ts --all   run the samples whatever changed
 *
 * Skip once with `git push --no-verify`.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";

import { SQL } from "bun";

const ROOT = path.resolve(import.meta.dir, "..");
const ENV_FILE = path.join(ROOT, ".env");
const ZERO_SHA = /^0+$/u;

const SAMPLES = [
  // Ultracite lint, typecheck, knip, boundaries and build on the widest stack.
  "ultracite-lint-clean",
  // Size budgets, bundle analysis, env and architecture checks.
  "tanstack-router-hono-quality-tooling",
  // `bootstrap` on a fresh non-UTC database, then sign-in, app access and RLS.
  "hono-trpc-access-pg",
];

/** Changes under these paths can change what `create` generates or how samples are checked. */
const RELEVANT = [
  "packages/template-generator/",
  "packages/types/",
  "apps/cli/src/",
  "apps/cli/test/generated-builds",
  "apps/cli/test/setup.ts",
  "apps/cli/package.json",
  "scripts/pre-push-samples.ts",
  "lefthook.yml",
  "bun.lock",
];

function fail(message: string): never {
  console.error(`\npre-push samples: ${message}\nSkip once with: git push --no-verify\n`);
  process.exit(1);
}

function git(args: string[]): string | undefined {
  const result = Bun.spawnSync(["git", ...args], { cwd: ROOT, stderr: "ignore" });
  return result.exitCode === 0 ? result.stdout.toString().trim() : undefined;
}

/** Files changed by the pushed refs; undefined when that cannot be told (run everything). */
async function pushedFiles(): Promise<string[] | undefined> {
  if (process.stdin.isTTY) return undefined;
  const lines = (await Bun.stdin.text()).split("\n").filter((line) => line.trim() !== "");
  const files = new Set<string>();
  for (const line of lines) {
    const [, localSha, , remoteSha] = line.trim().split(/\s+/u);
    if (!localSha || ZERO_SHA.test(localSha)) continue; // a deleted ref
    const base =
      remoteSha && !ZERO_SHA.test(remoteSha) && git(["cat-file", "-e", remoteSha]) !== undefined
        ? remoteSha
        : git(["merge-base", localSha, "origin/main"]);
    if (!base) return undefined;
    const changed = git(["diff", "--name-only", base, localSha]);
    if (changed === undefined) return undefined;
    for (const file of changed.split("\n")) if (file) files.add(file);
  }
  return [...files];
}

function readDotEnv(): Record<string, string> {
  if (!existsSync(ENV_FILE)) {
    fail(
      `no .env in the repo root. Copy .env.example to .env and set BTS_POSTGRES_URL to a Postgres connection that may create databases.`,
    );
  }
  return parseEnv(readFileSync(ENV_FILE, "utf8")) as Record<string, string>;
}

async function checkPostgres(url: string) {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    fail("BTS_POSTGRES_URL in .env is not a URL.");
  }
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    fail(`BTS_POSTGRES_URL in .env must start with postgres:// or postgresql://.`);
  }
  const sql = new SQL(url, { connectionTimeout: 10 });
  try {
    const [role] = await sql`
      SELECT rolsuper OR rolcreatedb AS "canCreate" FROM pg_roles WHERE rolname = current_user
    `;
    if (!role?.canCreate) {
      fail(`the BTS_POSTGRES_URL user cannot create databases; the samples create one per run.`);
    }
  } catch (error) {
    fail(
      `cannot connect to BTS_POSTGRES_URL (${parsed.host}): ${error instanceof Error ? error.message : String(error)}`,
    );
  } finally {
    await sql.close();
  }
}

function run(command: string[], cwd: string, env: Record<string, string> = {}) {
  console.log(`\n$ ${command.join(" ")}  (in ${path.relative(ROOT, cwd) || "."})`);
  const result = Bun.spawnSync(command, {
    cwd,
    env: { ...process.env, ...env },
    stdio: ["inherit", "inherit", "inherit"],
  });
  if (result.exitCode !== 0) fail(`\`${command.join(" ")}\` failed (exit ${result.exitCode}).`);
}

const files = process.argv.includes("--all") ? undefined : await pushedFiles();
if (files && !files.some((file) => RELEVANT.some((prefix) => file.startsWith(prefix)))) {
  console.log("pre-push samples: no template or generator changes; skipped.");
  process.exit(0);
}

const env = readDotEnv();
const postgresUrl = env.BTS_POSTGRES_URL?.trim();
if (!postgresUrl) fail("BTS_POSTGRES_URL is missing or empty in .env.");
await checkPostgres(postgresUrl);

const started = Date.now();
run(["bun", "run", "build"], path.join(ROOT, "packages/template-generator"));
run(
  ["bun", "test", "test/generated-builds.test.ts", "--timeout", "2400000"],
  path.join(ROOT, "apps/cli"),
  {
    BTS_BUILD_SAMPLES: "1",
    BTS_BUILD_SAMPLE_FILTER: SAMPLES.join(","),
    BTS_POSTGRES_URL: postgresUrl,
    BTS_REQUIRE_POSTGRES: "1",
    // Empty keeps the default (apps/cli/.smoke).
    BTS_SMOKE_DIR: env.BTS_SMOKE_DIR ?? "",
  },
);
console.log(
  `\npre-push samples: ${SAMPLES.length} samples passed in ${Math.round((Date.now() - started) / 1000)}s.`,
);
