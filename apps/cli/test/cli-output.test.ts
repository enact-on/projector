import { expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";

import { execa } from "execa";
import fs from "fs-extra";
import { parse } from "jsonc-parser";

import { SMOKE_DIR } from "./setup";

// These tests spawn the built CLI (one or more ~2s cold starts on Windows).
setDefaultTimeout(30_000);

const cliPath = join(import.meta.dir, "../dist/cli.mjs");

function runCli(args: string[]) {
  return execa("node", [cliPath, ...args], {
    cwd: SMOKE_DIR,
    timeout: 15_000,
    env: { BTS_TELEMETRY: "0", BTS_SKIP_EXTERNAL_COMMANDS: "0", BTS_TEST_MODE: "0" },
  });
}

test("schema stdout exposes usable CLI and input contracts as JSON", async () => {
  const { stdout } = await runCli(["schema", "--name", "all"]);
  const schema = JSON.parse(stdout);
  expect(schema.schemas.createInput).toMatchObject({ type: "object" });
  expect(schema.schemas.addInput).toMatchObject({ type: "object" });
  expect(schema.cli.commands).toEqual(
    expect.arrayContaining(
      ["create-json", "add-json", "schema"].map((name) => expect.objectContaining({ name })),
    ),
  );
});

test("create-json preserves dry-run behavior and emits a JSON result", async () => {
  const { stdout } = await runCli([
    "create-json",
    "--json",
    JSON.stringify({
      projectName: "json-dry-run",
      yes: true,
      install: false,
      git: false,
      dryRun: true,
      disableAnalytics: true,
    }),
  ]);
  expect(JSON.parse(stdout)).toMatchObject({ success: true });
  expect(await fs.pathExists(join(SMOKE_DIR, "json-dry-run"))).toBe(false);
});

test("default create respects negated flags and add-json creates a workspace package", async () => {
  const projectDir = join(SMOKE_DIR, "command-output");
  await runCli([
    "command-output",
    "--yes",
    "--no-install",
    "--no-git",
    "--no-render-title",
    "--disable-analytics",
  ]);
  expect(await fs.pathExists(join(projectDir, "bts.jsonc"))).toBe(true);
  expect(await fs.pathExists(join(projectDir, "node_modules"))).toBe(false);
  expect(await fs.pathExists(join(projectDir, ".git"))).toBe(false);

  const { stdout } = await runCli([
    "add-json",
    "--json",
    JSON.stringify({ projectDir, package: "shared", install: false, disableAnalytics: true }),
  ]);
  expect(JSON.parse(stdout)).toMatchObject({ success: true });
  expect(await fs.pathExists(join(projectDir, "packages/shared/src/index.ts"))).toBe(true);
});

test("create ends with Projector commands, not upstream Better-T-Stack", async () => {
  const { stdout } = await runCli([
    "end-of-run-output",
    "--yes",
    // Bun, so the default npm toolchain check does not apply.
    "--package-manager",
    "bun",
    "--no-install",
    "--no-git",
    "--no-render-title",
    "--disable-analytics",
  ]);
  // The path of the clone that ran, so the command can be pasted.
  expect(stdout).toMatch(/node "?\S.*[\\/]apps[\\/]cli[\\/]dist[\\/]cli\.mjs"? history/);
  expect(stdout).not.toContain("/path/to/projector");
  expect(stdout).not.toMatch(/create[- ]better-t-stack@latest/);
  expect(stdout).not.toContain("Like Better T Stack?");
  expect(stdout).not.toContain("Special sponsors");
});

// execa leaves stdin an open pipe, as an agent or CI does: a prompt there waits forever.
test("create without a terminal exits 2 and lists every missing flag", async () => {
  const result = await execa(
    "node",
    [
      cliPath,
      "missing-flags",
      "--frontend",
      "tanstack-router",
      "--backend",
      "hono",
      "--runtime",
      "bun",
      "--api",
      "trpc",
      "--database",
      "none",
      "--orm",
      "none",
      "--auth",
      "none",
      "--payments",
      "none",
      "--addons",
      "turborepo",
      "--db-setup",
      "none",
      "--web-deploy",
      "none",
      "--server-deploy",
      "none",
      "--package-manager",
      "bun",
      "--no-install",
      "--no-git",
      "--no-render-title",
      "--disable-analytics",
    ],
    {
      cwd: SMOKE_DIR,
      timeout: 15_000,
      reject: false,
      env: { BTS_TELEMETRY: "0", BTS_SKIP_EXTERNAL_COMMANDS: "0", BTS_TEST_MODE: "0" },
    },
  );
  expect(result.timedOut).toBe(false);
  expect(result.exitCode).toBe(2);
  for (const flag of ["--email-renderer", "--i18n", "--shadcn-preset"]) {
    expect(result.stderr).toContain(flag);
  }
  expect(await fs.pathExists(join(SMOKE_DIR, "missing-flags"))).toBe(false);
});

test("generate accepts --no-install as well as --install false", async () => {
  const projectDir = join(SMOKE_DIR, "generate-no-install");
  await runCli([
    "generate-no-install",
    "--yes",
    // Bun, so the default npm toolchain check does not apply.
    "--package-manager",
    "bun",
    "--no-install",
    "--no-git",
    "--no-render-title",
    "--disable-analytics",
  ]);
  await runCli([
    "generate",
    "package",
    "--name",
    "shared",
    "--no-install",
    "--project-dir",
    projectDir,
  ]);
  expect(await fs.pathExists(join(projectDir, "packages/shared/package.json"))).toBe(true);
  await runCli([
    "generate",
    "package",
    "--name",
    "utils",
    "--install",
    "false",
    "--project-dir",
    projectDir,
  ]);
  expect(await fs.pathExists(join(projectDir, "packages/utils/package.json"))).toBe(true);
  await runCli([
    "generate",
    "app",
    "--kind",
    "backend",
    "--name",
    "worker",
    "--backend",
    "hono",
    "--no-install",
    "--project-dir",
    projectDir,
  ]);
  expect(await fs.pathExists(join(projectDir, "apps/worker/package.json"))).toBe(true);
  expect(await fs.pathExists(join(projectDir, "node_modules"))).toBe(false);
});

// Like runCli, but a failed or hung run is returned instead of thrown.
function runWithoutTerminal(args: string[]) {
  return execa("node", [cliPath, ...args], {
    cwd: SMOKE_DIR,
    timeout: 20_000,
    reject: false,
    env: { BTS_TELEMETRY: "0", BTS_SKIP_EXTERNAL_COMMANDS: "0", BTS_TEST_MODE: "0" },
  });
}

const QUIET_RUN_FLAGS = [
  // Bun, so the default npm toolchain check does not apply.
  "--package-manager",
  "bun",
  "--no-install",
  "--no-git",
  "--no-render-title",
  "--disable-analytics",
];

test("--yes takes the given stack flags and defaults that fit them for the rest", async () => {
  const projectDir = join(SMOKE_DIR, "yes-with-flags");
  // The default ORM (drizzle) does not support MongoDB, so the ORM default must follow it.
  const result = await runWithoutTerminal([
    "yes-with-flags",
    "--yes",
    "--frontend",
    "next",
    "--database",
    "mongodb",
    ...QUIET_RUN_FLAGS,
  ]);
  expect(result.timedOut).toBe(false);
  expect(result.exitCode).toBe(0);
  const config = parse(await fs.readFile(join(projectDir, "bts.jsonc"), "utf8"));
  expect(config).toMatchObject({ frontend: ["next"], database: "mongodb", backend: "hono" });
  expect(config.orm).not.toBe("drizzle");
});

test("create without a terminal exits 2 before writing when database setup would ask", async () => {
  const result = await runWithoutTerminal([
    "neon-mode-missing",
    // Every create step answered; only the provider's setup mode is left to ask.
    ..."--frontend tanstack-router --backend hono --runtime bun --api trpc --auth none".split(" "),
    ..."--payments none --email-renderer none --email-deploy none --addons turborepo".split(" "),
    ..."--i18n none --web-deploy none --server-deploy none --shadcn-preset nova".split(" "),
    ..."--no-portless --database postgres --orm drizzle --db-setup neon".split(" "),
    ...QUIET_RUN_FLAGS,
  ]);
  expect(result.timedOut).toBe(false);
  expect(result.exitCode).toBe(2);
  expect(result.stderr).toContain("--manual-db");
  expect(await fs.pathExists(join(SMOKE_DIR, "neon-mode-missing"))).toBe(false);
});

test("create --yes without a terminal takes manual database setup instead of asking", async () => {
  const projectDir = join(SMOKE_DIR, "neon-yes");
  const result = await runWithoutTerminal([
    "neon-yes",
    "--yes",
    "--database",
    "postgres",
    "--db-setup",
    "neon",
    ...QUIET_RUN_FLAGS,
  ]);
  expect(result.timedOut).toBe(false);
  expect(result.exitCode).toBe(0);
  expect(result.stdout).not.toContain("choose mode");
  expect(await fs.pathExists(join(projectDir, "bts.jsonc"))).toBe(true);
});

test("generate without a terminal exits 2 and lists the missing flags", async () => {
  const pkg = await runWithoutTerminal(["generate", "package", "--project-dir", SMOKE_DIR]);
  expect(pkg.timedOut).toBe(false);
  expect(pkg.exitCode).toBe(2);
  expect(pkg.stderr).toContain("--name");

  const app = await runWithoutTerminal(["generate", "app", "--project-dir", SMOKE_DIR]);
  expect(app.timedOut).toBe(false);
  expect(app.exitCode).toBe(2);
  for (const flag of ["--kind", "--name", "--frontend", "--backend"]) {
    expect(app.stderr).toContain(flag);
  }
});
