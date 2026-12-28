import { describe, expect, test } from "bun:test";

import type { ProjectConfig } from "@better-t-stack/types";
import { parse } from "yaml";

import { VirtualFileSystem } from "../src/core/virtual-fs";
import { addAppToAgentsMd, processAgentsMd } from "../src/processors/agents-md";
import { CI_WORKFLOW_PATH, processGithubActions } from "../src/processors/github-actions";

const baseConfig: ProjectConfig = {
  projectName: "acme",
  projectDir: "/tmp/acme",
  relativePath: "acme",
  database: "postgres",
  orm: "drizzle",
  backend: "hono",
  runtime: "bun",
  frontend: ["next"],
  addons: ["turborepo", "eslint", "vitest", "playwright", "github-actions"],
  auth: "better-auth",
  payments: "none",
  i18n: "none",
  git: true,
  packageManager: "pnpm",
  install: false,
  dbSetup: "none",
  api: "orpc",
  webDeploy: "none",
  serverDeploy: "none",
};
const SCRIPTS = {
  "check-types": "run",
  test: "run",
  build: "run",
  bootstrap: "run",
  "verify:fresh": "run",
  "test:e2e": "run",
};

function project(scripts: Record<string, string> = SCRIPTS) {
  const vfs = new VirtualFileSystem();
  vfs.writeJson("package.json", { name: "acme", scripts });
  return vfs;
}

function workflow(config: Partial<ProjectConfig> = {}, scripts?: Record<string, string>) {
  const vfs = project(scripts);
  processGithubActions(vfs, { ...baseConfig, ...config });
  return vfs.readFile(CI_WORKFLOW_PATH);
}

describe("github-actions addon", () => {
  test("checks a clean checkout against a database service", () => {
    const yaml = workflow();
    expect(yaml).toContain("image: postgres:18");
    expect(yaml).toContain("pnpm run verify:fresh postgresql://");
  });

  test("runs the tests beside the other checks, with no more than two installs", () => {
    const { jobs } = parse(workflow() ?? "") as {
      jobs: Record<string, { needs?: string; steps: { run?: string }[] }>;
    };
    expect(Object.keys(jobs)).toEqual(["checks", "tests"]);
    for (const [name, { needs, steps }] of Object.entries(jobs)) {
      expect(needs).toBeUndefined();
      expect(steps.some(({ run }) => run?.endsWith(`--only=${name}`))).toBe(true);
    }
  });

  test("has no test job without tests", () => {
    const yaml = workflow({ addons: ["github-actions"] }, { "verify:fresh": "run", build: "run" });
    expect(yaml).not.toContain("--only=tests");
  });

  test("passes the database URL through npm", () => {
    expect(workflow({ packageManager: "npm", database: "mysql" })).toContain(
      "npm run verify:fresh -- mysql://",
    );
  });

  test("starts no service without a database server", () => {
    expect(workflow({ database: "sqlite" })).not.toContain("services:");
  });

  test("runs the checks that need no environment when the database is hosted", () => {
    const yaml = workflow({ dbSetup: "neon" });
    expect(yaml).not.toContain("verify:fresh");
    expect(yaml).not.toContain("test:e2e");
    expect(yaml).toContain("- run: pnpm install --frozen-lockfile");
    expect(yaml).toContain("check pnpm run check:ci\n");
    expect(yaml).toContain("check pnpm run test\n");
  });

  test("is written only when chosen", () => {
    expect(workflow({ addons: ["turborepo"] })).toBeUndefined();
  });
});

describe("AGENTS.md", () => {
  test("names only commands the project has", () => {
    const vfs = project({ dev: "run", "check-types": "run", "db:push": "turbo run db:push" });
    processAgentsMd(vfs, baseConfig);
    const guide = vfs.readFile("AGENTS.md") ?? "";

    expect(guide).toContain("`pnpm run check-types`");
    expect(guide).toContain("pnpm --filter ./packages/db run db:push");
    const commands = [...guide.matchAll(/`pnpm run ([\w:-]+)/gu)].map(([, script]) => script);
    // `check` comes with the linter, which the CLI sets up after the files are written.
    expect(
      commands.filter((script) => !["dev", "check-types", "db:push", "check"].includes(script!)),
    ).toEqual([]);
  });

  test("points to the resource generator only on the stack it supports", () => {
    const guide = (config: Partial<ProjectConfig>) => {
      const vfs = project();
      processAgentsMd(vfs, { ...baseConfig, ...config });
      return vfs.readFile("AGENTS.md");
    };
    expect(guide({ addons: ["auth-organization"] })).toContain("generate resource");
    expect(guide({ api: "trpc", addons: ["auth-organization"] })).not.toContain(
      "generate resource",
    );
  });

  test("lists an app added later below the others", () => {
    const guide = "- `apps/web`: the web app\n- `packages/api`: API procedures\n";
    expect(addAppToAgentsMd(guide, "admin", "frontend")).toBe(
      "- `apps/web`: the web app\n- `apps/admin`: another web app\n- `packages/api`: API procedures\n",
    );
    expect(addAppToAgentsMd("My own notes", "admin", "frontend")).toBeUndefined();
  });

  test("leaves an existing file alone", () => {
    const vfs = project();
    vfs.writeFile("AGENTS.md", "mine");
    processAgentsMd(vfs, baseConfig);
    expect(vfs.readFile("AGENTS.md")).toBe("mine");
  });
});
