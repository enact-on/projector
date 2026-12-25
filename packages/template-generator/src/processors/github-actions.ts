/**
 * GitHub Actions addon: `.github/workflows/ci.yml`, which runs every check the project has on
 * pull requests and on the main branch.
 *
 * Projects with `verify:fresh` run that script, so CI and a developer's fresh clone go through
 * the same steps. The others (their environment or database cannot be set up unattended) run
 * the checks that need neither, one step each.
 */

import type { ProjectConfig } from "@better-t-stack/types";

import type { VirtualFileSystem } from "../core/virtual-fs";

export const CI_WORKFLOW_PATH = ".github/workflows/ci.yml";

type PackageManager = ProjectConfig["packageManager"];

/** Steps that put the package manager on a GitHub runner. */
export function workflowSetupSteps(packageManager: PackageManager): string {
  const node = `      - uses: actions/setup-node@v7
        with:
          node-version: lts/*`;
  switch (packageManager) {
    case "bun":
      return `${node}
      - uses: oven-sh/setup-bun@v2`;
    case "pnpm":
      return `      - uses: pnpm/action-setup@v6
${node}`;
    case "npm":
      return `${node}
      # npm workspaces use the allowScripts install-script policy, which needs npm 11.16 or later.
      - run: npm install --global npm@latest`;
  }
}

export function frozenInstall(packageManager: PackageManager): string {
  return packageManager === "npm" ? "npm ci" : `${packageManager} install --frozen-lockfile`;
}

type Scripts = Record<string, string>;

/** Whether the project gets `check:ci`, a linter run that changes no files. */
export function hasLinter(config: Pick<ProjectConfig, "addons">): boolean {
  return config.addons.some((addon) => ["biome", "oxlint", "eslint", "vite-plus"].includes(addon));
}

/** A database the job can start, and the URL `verify:fresh` gets for it. */
const SERVICES = {
  postgres: {
    image: "postgres:18",
    env: { POSTGRES_PASSWORD: "ci", POSTGRES_DB: "ci" },
    port: 5432,
    healthcheck: "pg_isready",
    url: "postgresql://postgres:ci@localhost:5432/ci",
  },
  mysql: {
    image: "mysql:9.7",
    env: { MYSQL_ROOT_PASSWORD: "ci", MYSQL_DATABASE: "ci" },
    port: 3306,
    healthcheck: "mysqladmin ping -uroot -pci",
    url: "mysql://root:ci@localhost:3306/ci",
  },
} as const;

type Service = (typeof SERVICES)[keyof typeof SERVICES];
type Environment = { service?: Service };

/**
 * How `verify:fresh` can run on a GitHub runner, or undefined when it cannot: hosted databases
 * use drivers that do not reach a plain local server.
 */
function freshEnvironment(config: ProjectConfig, scripts: Scripts): Environment | undefined {
  if (scripts["verify:fresh"] === undefined) return undefined;
  const { database, dbSetup } = config;
  if (database === "none") return {};
  if (dbSetup !== "none" && dbSetup !== "docker") return undefined;
  if (database === "sqlite") return {};
  if (database === "postgres" || database === "mysql") return { service: SERVICES[database] };
  return undefined;
}

/** Checks that need no environment or database, in the order they depend on each other. */
const STANDALONE_CHECKS = [
  "check-types",
  "check:ci",
  "lint",
  "lint:unused",
  "lint:slop",
  "lint:css",
  "lint:architecture",
  "lint:deps",
  "env:check:examples",
  "test",
];

function serviceBlock(service: Service): string {
  const env = Object.entries(service.env)
    .map(([key, value]) => `          ${key}: ${value}`)
    .join("\n");
  return `    services:
      database:
        image: ${service.image}
        env:
${env}
        ports:
          - ${service.port}:${service.port}
        options: >-
          --health-cmd "${service.healthcheck}"
          --health-interval 5s
          --health-timeout 5s
          --health-retries 20
`;
}

function job(name: string, title: string, service: Service | undefined, steps: string): string {
  return `  ${name}:
    name: ${title}
    runs-on: ubuntu-latest
    timeout-minutes: 30
${service ? serviceBlock(service) : ""}    steps:
      - uses: actions/checkout@v7
        with:
          persist-credentials: false
${steps}`;
}

function runSteps(commands: readonly string[]): string {
  return commands.map((command) => `      - run: ${command}`).join("\n");
}

export function generateCiWorkflow(config: ProjectConfig, scripts: Scripts): string {
  const { packageManager } = config;
  const run = (script: string, argument?: string) => {
    const separator = packageManager === "npm" ? " --" : "";
    return `${packageManager} run ${script}${argument ? `${separator} ${argument}` : ""}`;
  };
  const setup = workflowSetupSteps(packageManager);
  const install = frozenInstall(packageManager);
  const environment = freshEnvironment(config, scripts);
  const exec = { bun: "bunx", pnpm: "pnpm exec", npm: "npx" }[packageManager];

  const jobs: string[] = [];
  if (environment) {
    const { service } = environment;
    jobs.push(
      job(
        "checks",
        "Checks",
        service,
        `${setup}
      # Installs, writes each .env, applies the schema and runs every check and the build.
      - run: ${run("verify:fresh", service?.url)}`,
      ),
    );
    if (config.addons.includes("playwright") && scripts["test:e2e"]) {
      jobs.push(
        job(
          "e2e",
          "Browser tests",
          service,
          `${setup}
${runSteps([install, run("bootstrap", service?.url)])}
      - run: ${exec} playwright install --with-deps chromium
        working-directory: apps/web
${runSteps([run("test:e2e")])}
      - uses: actions/upload-artifact@v7
        if: failure()
        with:
          name: playwright-report
          path: apps/web/playwright-report/
          if-no-files-found: ignore`,
        ),
      );
    }
  } else {
    const checks = STANDALONE_CHECKS.filter((script) => scripts[script] !== undefined);
    if (config.addons.includes("ultracite")) checks.splice(1, 0, "ultracite");
    jobs.push(
      job(
        "checks",
        "Checks",
        undefined,
        `${setup}
${runSteps([
  install,
  ...checks.map((check) => (check === "ultracite" ? `${exec} ultracite check` : run(check))),
])}
      # Add \`${run("build")}\` once the job has the variables the build reads.`,
      ),
    );
  }

  return `# Runs the project's checks on every pull request and on the main branch.
name: CI

on:
  pull_request:
  push:
    branches: [main]

permissions:
  contents: read

concurrency:
  group: ci-\${{ github.ref }}
  cancel-in-progress: \${{ github.event_name == 'pull_request' }}

jobs:
${jobs.join("\n\n")}
`;
}

export function processGithubActions(vfs: VirtualFileSystem, config: ProjectConfig): void {
  if (!config.addons.includes("github-actions")) return;
  const root = vfs.readJson<{ scripts?: Scripts }>("package.json");
  const scripts = { ...root?.scripts };
  // The CLI adds the linters' scripts after the files are written.
  if (hasLinter(config)) scripts["check:ci"] ??= "";
  vfs.writeFile(CI_WORKFLOW_PATH, generateCiWorkflow(config, scripts));
}
