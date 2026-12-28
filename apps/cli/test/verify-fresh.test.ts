import { describe, expect, it } from "bun:test";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { execa } from "execa";

import { createVirtual } from "../src/index";
import { collectFiles, SMOKE_DIR } from "./setup";

type CreateOptions = Parameters<typeof createVirtual>[0];

/**
 * A fresh clone passes its checks in a documented order: install, the local database,
 * bootstrap (never a hand-copied .env), then types before lint, env files, tests and build.
 */
const baseConfig = {
  projectName: "verify-fresh",
  packageManager: "bun",
  install: false,
  git: false,
  payments: "none",
  auth: "better-auth",
  api: "orpc",
  database: "postgres",
  orm: "drizzle",
  dbSetup: "docker",
  webDeploy: "none",
  serverDeploy: "none",
  frontend: ["tanstack-router"],
  backend: "hono",
  runtime: "bun",
  addons: ["turborepo", "env-check", "knip", "vitest", "playwright"],
} satisfies Partial<CreateOptions>;

async function generate(overrides: Partial<CreateOptions> = {}) {
  const result = await createVirtual({ ...baseConfig, ...overrides } as CreateOptions);
  if (result.isErr()) throw result.error;
  return collectFiles(result.value.root, result.value.root.path);
}

function file(files: Map<string, string>, path: string) {
  const content = files.get(path);
  if (content === undefined) throw new Error(`Missing ${path}`);
  return content;
}

/** A project with the generated script and root scripts that only record that they ran. */
async function stubProject(files: Map<string, string>, name: string, failing?: string) {
  const dir = join(SMOKE_DIR, name);
  await rm(dir, { recursive: true, force: true });
  await mkdir(join(dir, "scripts"), { recursive: true });
  await writeFile(join(dir, "scripts/verify-fresh.ts"), file(files, "scripts/verify-fresh.ts"));
  const { scripts = {} } = JSON.parse(file(files, "package.json")) as {
    scripts?: Record<string, string>;
  };
  const recorded = Object.fromEntries(
    Object.keys(scripts).map((script) => [
      script,
      script === failing ? `echo ${script} >> ran.log && exit 1` : `echo ${script} >> ran.log`,
    ]),
  );
  await writeFile(
    join(dir, "package.json"),
    JSON.stringify({ name, private: true, type: "module", scripts: recorded }, null, 2),
  );
  return dir;
}

async function ran(dir: string) {
  return (await readFile(join(dir, "ran.log"), "utf8")).trim().split("\n");
}

describe("verify:fresh", () => {
  it("is generated with bootstrap and listed in the README's quality gates", async () => {
    const files = await generate({ packageManager: "pnpm", runtime: "node" });
    const { scripts } = JSON.parse(file(files, "package.json")) as {
      scripts: Record<string, string>;
    };
    expect(scripts["verify:fresh"]).toBe("node scripts/verify-fresh.ts");
    expect(file(files, "README.md")).toContain("pnpm run verify:fresh [database-url]");
  });

  it("starts the database, bootstraps, then runs types before every other check", async () => {
    const files = await generate();
    const dir = await stubProject(files, "verify-fresh-order");
    const result = await execa("bun", ["scripts/verify-fresh.ts"], { cwd: dir, reject: false });
    expect(result.exitCode, result.stderr).toBe(0);
    const order = await ran(dir);
    expect(order.slice(0, 3)).toEqual(["db:start", "bootstrap", "check-types"]);
    for (const check of ["lint:unused", "env:check", "test", "build"]) {
      expect(order).toContain(check);
      expect(order.indexOf(check)).toBeGreaterThan(order.indexOf("check-types"));
    }
    expect(order.indexOf("build")).toBe(order.length - 1);
    // A browser run and untranslated catalogs are not part of a fresh clone's checks.
    expect(order).not.toContain("test:e2e");
    expect(order).not.toContain("dev");
  });

  it("uses a given database instead of starting one, and stops at the first failure", async () => {
    const files = await generate();
    const dir = await stubProject(files, "verify-fresh-failure", "check-types");
    const result = await execa(
      "bun",
      ["scripts/verify-fresh.ts", "postgresql://user:secret@db.test:5432/app"],
      { cwd: dir, reject: false },
    );
    expect(result.exitCode).toBe(1);
    expect(await ran(dir)).toEqual([
      "bootstrap postgresql://user:secret@db.test:5432/app",
      "check-types",
    ]);
  });

  it("runs every test and every other check in two halves for CI, and lists each result", async () => {
    const files = await generate();
    const url = "postgresql://user:secret@db.test:5432/app";
    const half = async (only: string, failing?: string) => {
      const dir = await stubProject(files, `verify-fresh-${only}`, failing);
      await mkdir(join(dir, "apps/web"), { recursive: true });
      await writeFile(
        join(dir, "apps/web/package.json"),
        JSON.stringify({ scripts: { "test:e2e:install": "echo browser >> ../../ran.log" } }),
      );
      const summary = join(dir, "summary.md");
      const { exitCode } = await execa("bun", ["scripts/verify-fresh.ts", url, `--only=${only}`], {
        cwd: dir,
        reject: false,
        env: { GITHUB_STEP_SUMMARY: summary },
      });
      return { exitCode, order: await ran(dir), summary: await readFile(summary, "utf8") };
    };

    const tests = await half("tests");
    expect(tests.exitCode).toBe(0);
    // The browser tests run against the build, so it is made in their half.
    expect(tests.order.slice(1)).toEqual(["test", "build", "browser", "test:e2e"]);

    // A fault does not hide the ones after it.
    const checks = await half("checks", "check-types");
    expect(checks.exitCode).toBe(1);
    expect(checks.order).toContain("lint:unused");
    for (const other of ["test", "build"]) expect(checks.order).not.toContain(other);
    expect(checks.summary).toMatch(/check-types` \| \*\*failed\*\* \| \d+ s/);
    expect(checks.summary).toMatch(/lint:unused` \| passed/);
    expect(checks.summary).not.toContain("secret");
  });

  it("is left out where bootstrap is", async () => {
    const files = await generate({ addons: ["turborepo", "varlock"] });
    expect(files.has("scripts/verify-fresh.ts")).toBe(false);
  });
});
