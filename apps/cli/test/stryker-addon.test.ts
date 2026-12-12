import { describe, expect, it } from "bun:test";
import { join } from "node:path";

import fs from "fs-extra";

import { add, create, createVirtual } from "../src/index";
import { collectFiles, SMOKE_DIR } from "./setup";

type CreateOptions = Parameters<typeof createVirtual>[0];
type PackageJson = {
  name?: string;
  scripts?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

const WORKFLOW = ".github/workflows/mutation-testing.yml";

const baseConfig = {
  projectName: "stryker-addon",
  packageManager: "bun",
  install: false,
  git: false,
  payments: "none",
  auth: "better-auth",
  backend: "hono",
  runtime: "bun",
  api: "trpc",
  database: "sqlite",
  orm: "drizzle",
  dbSetup: "none",
  webDeploy: "none",
  serverDeploy: "none",
  frontend: ["tanstack-router"],
  addons: ["vitest", "stryker"],
} satisfies Partial<CreateOptions>;

async function generate(overrides: Partial<CreateOptions> = {}) {
  const result = await createVirtual({ ...baseConfig, ...overrides } as CreateOptions);
  if (result.isErr()) throw result.error;
  return collectFiles(result.value.root, result.value.root.path);
}

async function generateError(overrides: Partial<CreateOptions>) {
  const result = await createVirtual({ ...baseConfig, ...overrides } as CreateOptions);
  if (result.isOk()) throw new Error("expected the configuration to be rejected");
  return result.error.message;
}

function readJson<T = PackageJson>(files: Map<string, string>, path: string): T {
  const content = files.get(path);
  if (content === undefined) throw new Error(`missing ${path}`);
  return JSON.parse(content) as T;
}

describe("stryker addon", () => {
  it("mutation-tests packages/api with its Vitest suite", async () => {
    const files = await generate({ addons: ["turborepo", "vitest", "stryker"] });

    const api = readJson(files, "packages/api/package.json");
    expect(api.scripts?.["test:mutation"]).toBe("stryker run");
    expect(Object.keys(api.devDependencies ?? {})).toEqual(
      expect.arrayContaining(["@stryker-mutator/core", "@stryker-mutator/vitest-runner"]),
    );

    const stryker = readJson<{
      testRunner: string;
      plugins: string[];
      mutate: string[];
      reporters: string[];
      thresholds: { break: number | null };
    }>(files, "packages/api/stryker.config.json");
    expect(stryker.testRunner).toBe("vitest");
    // Isolated installs hide the runner from Stryker's own plugin discovery.
    expect(stryker.plugins).toContain("@stryker-mutator/vitest-runner");
    expect(stryker.mutate).toContain("!src/**/*.test.ts");
    // The summary script reads the JSON report.
    expect(stryker.reporters).toContain("json");
    expect(stryker.thresholds.break).toBeNull();

    const root = readJson(files, "package.json");
    expect(root.scripts?.["test:mutation"]).toBe(`turbo run test:mutation -F ${api.name}`);
    expect(root.scripts?.["test:mutation:report"]).toBe("bun scripts/mutation-report.mjs");
    expect(files.has("scripts/mutation-report.mjs")).toBe(true);

    const turbo = readJson<{ tasks: Record<string, { cache?: boolean }> }>(files, "turbo.json");
    expect(turbo.tasks["test:mutation"]?.cache).toBe(false);

    const gitignore = (files.get(".gitignore") ?? "").split("\n");
    expect(gitignore).toEqual(expect.arrayContaining([".stryker-tmp", "**/reports/mutation/"]));
    // The summary is committed by the workflow, so it must not be ignored.
    expect(gitignore).not.toContain("reports/");
  });

  it("schedules a workflow that keeps one report pull request up to date", async () => {
    const workflow = (await generate()).get(WORKFLOW) ?? "";
    expect(workflow).toContain("schedule:");
    expect(workflow).toContain("workflow_dispatch:");
    expect(workflow).toContain("pull-requests: write");
    expect(workflow).toContain("REPORT_BRANCH: chore/mutation-report");
    expect(workflow).toContain("gh pr create");
    expect(workflow).toContain("gh pr edit");
    expect(workflow).toContain("actions/upload-artifact");
  });

  for (const [packageManager, install, script] of [
    ["bun", "bun install --frozen-lockfile", "bun run scripts/mutation-report.mjs"],
    ["pnpm", "pnpm install --frozen-lockfile", "node scripts/mutation-report.mjs"],
    ["npm", "npm ci", "node scripts/mutation-report.mjs"],
  ] as const) {
    it(`installs and runs with ${packageManager} in the workflow`, async () => {
      const files = await generate({ packageManager });
      const workflow = files.get(WORKFLOW) ?? "";
      expect(workflow).toContain(`run: ${install}`);
      expect(workflow).toContain(`run: ${packageManager} run test:mutation`);
      expect(workflow).toContain(`run: ${packageManager} run test:mutation:report`);
      expect(readJson(files, "package.json").scripts?.["test:mutation:report"]).toBe(
        script.replace("bun run", "bun"),
      );
    });
  }

  it("runs the API workspace through the package manager without a task runner", async () => {
    const files = await generate({ packageManager: "pnpm" });
    const api = readJson(files, "packages/api/package.json");
    expect(readJson(files, "package.json").scripts?.["test:mutation"]).toBe(
      `pnpm --filter ${api.name} test:mutation`,
    );
  });

  it("registers an uncached nx target", async () => {
    const files = await generate({ addons: ["nx", "vitest", "stryker"] });
    const nx = readJson<{ targetDefaults: Record<string, { cache?: boolean }> }>(files, "nx.json");
    expect(nx.targetDefaults["test:mutation"]?.cache).toBe(false);
  });

  it("documents the workflow and the repository setting it needs", async () => {
    const readme = (await generate()).get("README.md") ?? "";
    expect(readme).toContain("## Mutation Testing");
    expect(readme).toContain("Allow GitHub Actions to create and approve pull requests");
  });

  it("requires the vitest addon", async () => {
    expect(await generateError({ addons: ["stryker"] })).toContain("requires the vitest addon");
  });

  it("requires a tRPC or oRPC API", async () => {
    expect(await generateError({ api: "none" })).toContain("--api trpc");
  });

  it("is not generated unless selected", async () => {
    const files = await generate({ addons: ["vitest"] });
    expect(files.has("packages/api/stryker.config.json")).toBe(false);
    expect(files.has(WORKFLOW)).toBe(false);
    expect(readJson(files, "package.json").scripts?.["test:mutation"]).toBeUndefined();
  });
});

describe("mutation report script", () => {
  it("summarizes the mutants no test caught", async () => {
    const files = await generate();
    const projectDir = join(SMOKE_DIR, "stryker-report-script");
    await fs.remove(projectDir);
    await fs.outputFile(
      join(projectDir, "scripts/mutation-report.mjs"),
      files.get("scripts/mutation-report.mjs") ?? "",
    );
    const mutant = (id: string, status: string, line: number, replacement: string) => ({
      id,
      mutatorName: "StringLiteral",
      replacement,
      status,
      location: { start: { line, column: 1 }, end: { line, column: 2 } },
    });
    await fs.outputJson(join(projectDir, "packages/api/reports/mutation/mutation.json"), {
      schemaVersion: "1.0",
      thresholds: { high: 80, low: 60 },
      files: {
        "src/routers/index.ts": {
          language: "typescript",
          source: "",
          mutants: [
            mutant("1", "Killed", 3, '""'),
            mutant("2", "Timeout", 4, '""'),
            mutant("3", "Survived", 9, "``"),
            mutant("4", "NoCoverage", 7, '"Stryker was here!"'),
            mutant("5", "CompileError", 8, '""'),
          ],
        },
      },
    });

    const run = Bun.spawnSync(["node", "scripts/mutation-report.mjs"], {
      cwd: projectDir,
      env: { ...process.env, GITHUB_SHA: "0123456789abcdef", GITHUB_STEP_SUMMARY: "" },
    });
    expect(run.exitCode).toBe(0);

    const summary = await fs.readFile(join(projectDir, "reports/mutation-summary.md"), "utf8");
    expect(summary).toBe(run.stdout.toString());
    expect(summary).toContain("Commit: `0123456`");
    // Killed and timed-out mutants are caught; compile errors are neither caught nor missed.
    expect(summary).toContain("| packages/api | 50.0% | 2 | 2 |");
    const listed = summary.split("\n").filter((line) => line.startsWith("- "));
    expect(listed).toEqual([
      '- `src/routers/index.ts:7` StringLiteral, no test runs this code: replaced with `"Stryker was here!"`',
      "- `src/routers/index.ts:9` StringLiteral, survived: replaced with ``` `` ```",
    ]);
  });

  it("reports a workspace whose Stryker run left no report", async () => {
    const files = await generate();
    const projectDir = join(SMOKE_DIR, "stryker-report-missing");
    await fs.remove(projectDir);
    await fs.outputFile(
      join(projectDir, "scripts/mutation-report.mjs"),
      files.get("scripts/mutation-report.mjs") ?? "",
    );
    const run = Bun.spawnSync(["node", "scripts/mutation-report.mjs"], { cwd: projectDir });
    expect(run.exitCode).toBe(0);
    expect(run.stdout.toString()).toContain("| packages/api | no report | | |");
  });
});

describe("adding stryker to an existing project", () => {
  async function createProject(name: string, addons: CreateOptions["addons"]) {
    const projectDir = join(SMOKE_DIR, name);
    await fs.remove(projectDir);
    const { projectName: _projectName, ...config } = baseConfig;
    const result = await create(projectDir, {
      ...config,
      addons,
      directoryConflict: "overwrite",
      disableAnalytics: true,
    } as Parameters<typeof create>[1]);
    if (result.isErr()) throw result.error;
    return projectDir;
  }

  it("reuses the project's Vitest setup", async () => {
    const projectDir = await createProject("stryker-add", ["turborepo", "vitest"]);
    const added = await add({ projectDir, addons: ["stryker"], install: false });
    expect(added.success).toBe(true);

    expect(await fs.pathExists(join(projectDir, "packages/api/stryker.config.json"))).toBe(true);
    expect(await fs.pathExists(join(projectDir, WORKFLOW))).toBe(true);
    const turbo = await fs.readJson(join(projectDir, "turbo.json"));
    expect(turbo.tasks["test:mutation"]).toEqual({ cache: false });
    // The existing test tasks are kept.
    expect(turbo.tasks.test).toBeDefined();
  });

  it("refuses a project without Vitest", async () => {
    const projectDir = await createProject("stryker-add-no-vitest", ["turborepo"]);
    const added = await add({ projectDir, addons: ["stryker"], install: false });
    expect(added.success).toBe(false);
    expect(added.error).toContain("requires the vitest addon");
    expect(await fs.pathExists(join(projectDir, WORKFLOW))).toBe(false);
  });
});
