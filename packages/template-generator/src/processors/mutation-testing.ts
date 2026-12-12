/**
 * Stryker addon: weekly mutation testing for `packages/api`.
 *
 * Stryker makes small changes to the API code (mutants) and runs the Vitest suite against
 * each one. A mutant no test notices marks code that could break without a failing test.
 * A scheduled GitHub workflow runs it and keeps one pull request open with the mutants
 * that survived, so the report lands where the team reviews code instead of failing builds.
 *
 * Only `packages/api` is mutated: its router tests run in-process with no database, browser
 * or `.env`, which a scheduled CI job does not have. The server and web suites need those.
 */

import type { ProjectConfig } from "@better-t-stack/types";

import type { JsonValue } from "../core/json-types";
import type { VirtualFileSystem } from "../core/virtual-fs";
import { addPackageDependency } from "../utils/add-deps";
import { appendGitignoreEntries, getRunners } from "./testing";

type PackageJson = {
  name?: string;
  scripts?: Record<string, string>;
  [key: string]: JsonValue | undefined;
};

export const MUTATION_WORKSPACE = "packages/api";
export const MUTATION_SUMMARY_PATH = "reports/mutation-summary.md";
export const MUTATION_REPORT_BRANCH = "chore/mutation-report";
export const MUTATION_WORKFLOW_PATH = ".github/workflows/mutation-testing.yml";
const REPORT_SCRIPT_PATH = "scripts/mutation-report.mjs";

/**
 * Writes the Stryker config, scripts, report script and workflow. Needs the vitest addon's
 * `packages/api/vitest.config.ts`, so it runs after the testing addons on creation and on `add`.
 */
export function processMutationTesting(vfs: VirtualFileSystem, config: ProjectConfig): void {
  const packagePath = `${MUTATION_WORKSPACE}/package.json`;
  if (!vfs.exists(`${MUTATION_WORKSPACE}/vitest.config.ts`) || !vfs.exists(packagePath)) return;

  addPackageDependency({
    vfs,
    packagePath,
    devDependencies: ["@stryker-mutator/core", "@stryker-mutator/vitest-runner"],
  });
  const apiPackage = vfs.readJson<PackageJson>(packagePath);
  if (!apiPackage?.name) return;
  apiPackage.scripts = { ...apiPackage.scripts, "test:mutation": "stryker run" };
  vfs.writeJson(packagePath, apiPackage);
  vfs.writeJson(`${MUTATION_WORKSPACE}/stryker.config.json`, STRYKER_CONFIG);

  const rootPackage = vfs.readJson<PackageJson>("package.json");
  if (rootPackage) {
    const runtime = config.packageManager === "bun" ? "bun" : "node";
    rootPackage.scripts = {
      ...rootPackage.scripts,
      "test:mutation": getRunners(config).one(apiPackage.name, "test:mutation"),
      "test:mutation:report": `${runtime} ${REPORT_SCRIPT_PATH}`,
    };
    vfs.writeJson("package.json", rootPackage);
  }

  vfs.writeFile(REPORT_SCRIPT_PATH, MUTATION_REPORT_SCRIPT);
  vfs.writeFile(MUTATION_WORKFLOW_PATH, generateMutationWorkflow(config.packageManager));
  appendGitignoreEntries(vfs, ".gitignore", ["# Stryker", ".stryker-tmp", "**/reports/mutation/"]);
}

const STRYKER_CONFIG = {
  $schema: "./node_modules/@stryker-mutator/core/schema/stryker-schema.json",
  testRunner: "vitest",
  // Listed explicitly: with isolated installs (pnpm, Bun) Stryker cannot discover the runner
  // next to its own package.
  plugins: ["@stryker-mutator/vitest-runner"],
  vitest: { configFile: "vitest.config.ts" },
  mutate: ["src/**/*.ts", "!src/**/*.test.ts"],
  reporters: ["clear-text", "progress", "html", "json"],
  // Reported, never enforced: the weekly pull request shows the score instead of failing CI.
  thresholds: { high: 80, low: 60, break: null },
} satisfies Record<string, JsonValue>;

type PackageManager = ProjectConfig["packageManager"];

function getWorkflowSetup(packageManager: PackageManager): string {
  const node = `      - uses: actions/setup-node@v7
        with:
          node-version: lts/*`;
  switch (packageManager) {
    case "bun":
      return `${node}
      - uses: oven-sh/setup-bun@v2
      - run: bun install --frozen-lockfile`;
    case "pnpm":
      return `      - uses: pnpm/action-setup@v6
${node}
      - run: pnpm install --frozen-lockfile`;
    case "npm":
      return `${node}
      # npm workspaces use the allowScripts install-script policy, which needs npm 11.16 or later.
      - run: npm install --global npm@latest
      - run: npm ci`;
  }
}

export function generateMutationWorkflow(packageManager: PackageManager): string {
  return `# Weekly mutation testing with Stryker (the stryker addon).
#
# Stryker changes ${MUTATION_WORKSPACE} in small ways and runs its tests against each change.
# The mutants no test caught are written to ${MUTATION_SUMMARY_PATH} and kept in one open
# pull request from the ${MUTATION_REPORT_BRANCH} branch, updated on every run. The full
# HTML report is attached to each run as the mutation-report artifact.
#
# GitHub only lets this workflow open pull requests once a repository admin enables
# Settings > Actions > General > "Allow GitHub Actions to create and approve pull requests".
name: Mutation testing

on:
  schedule:
    - cron: "23 4 * * 1"
  workflow_dispatch:

permissions:
  contents: write
  pull-requests: write

concurrency:
  group: mutation-testing
  cancel-in-progress: false

jobs:
  mutation-testing:
    runs-on: ubuntu-latest
    timeout-minutes: 60
    steps:
      - uses: actions/checkout@v7
${getWorkflowSetup(packageManager)}
      - name: Run Stryker
        run: ${packageManager} run test:mutation
      - name: Summarize surviving mutants
        run: ${packageManager} run test:mutation:report
      - name: Upload the HTML report
        if: always()
        uses: actions/upload-artifact@v7
        with:
          name: mutation-report
          path: ${MUTATION_WORKSPACE}/reports/mutation/
          if-no-files-found: ignore
      - name: Open or update the report pull request
        env:
          GH_TOKEN: \${{ github.token }}
          BASE_BRANCH: \${{ github.event.repository.default_branch }}
          REPORT_BRANCH: ${MUTATION_REPORT_BRANCH}
          SUMMARY: ${MUTATION_SUMMARY_PATH}
        run: |
          git config user.name "github-actions[bot]"
          git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
          git switch --force-create "$REPORT_BRANCH"
          git add "$SUMMARY"
          if git diff --cached --quiet; then
            echo "The report matches $BASE_BRANCH; no pull request to update."
            exit 0
          fi
          git commit --message "test: update mutation testing report"
          git push --force origin "$REPORT_BRANCH"
          if [ -n "$(gh pr list --head "$REPORT_BRANCH" --state open --json number --jq '.[].number')" ]; then
            gh pr edit "$REPORT_BRANCH" --body-file "$SUMMARY"
          else
            gh pr create --base "$BASE_BRANCH" --head "$REPORT_BRANCH" \\
              --title "Mutation testing report" --body-file "$SUMMARY"
          fi
`;
}

const MUTATION_REPORT_SCRIPT = `// Turns Stryker's JSON report into ${MUTATION_SUMMARY_PATH}, the body of the weekly
// mutation testing pull request (${MUTATION_WORKFLOW_PATH}). Run \`test:mutation\` first.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const WORKSPACES = ["${MUTATION_WORKSPACE}"];
const SUMMARY_PATH = "${MUTATION_SUMMARY_PATH}";
// Mutants listed per workspace. The HTML report attached to the workflow run has all of them.
const MAX_LISTED = 50;
const DETECTED = new Set(["Killed", "Timeout"]);
const UNDETECTED = { NoCoverage: "no test runs this code", Survived: "survived" };

function percent(part, whole) {
  if (whole === 0) {
    return "n/a";
  }
  return \`\${((part / whole) * 100).toFixed(1)}%\`;
}

// Inline code that stays intact when the text itself contains backticks.
function code(text) {
  const oneLine = text.replaceAll(/\\s+/gu, " ").trim();
  const short = oneLine.length > 80 ? \`\${oneLine.slice(0, 77)}...\` : oneLine;
  const runs = short.match(/\`+/gu) ?? [];
  const fence = "\`".repeat(Math.max(0, ...runs.map((run) => run.length)) + 1);
  return fence.length === 1 ? \`\${fence}\${short}\${fence}\` : \`\${fence} \${short} \${fence}\`;
}

function readWorkspace(workspace) {
  const reportPath = \`\${workspace}/reports/mutation/mutation.json\`;
  if (!existsSync(reportPath)) {
    return { workspace, missing: true };
  }
  const report = JSON.parse(readFileSync(reportPath, "utf8"));
  let detected = 0;
  const undetected = [];
  for (const [file, { mutants }] of Object.entries(report.files)) {
    for (const mutant of mutants) {
      if (DETECTED.has(mutant.status)) {
        detected += 1;
      } else if (Object.hasOwn(UNDETECTED, mutant.status)) {
        undetected.push({ file, mutant });
      }
    }
  }
  undetected.sort(
    (a, b) =>
      a.file.localeCompare(b.file) ||
      a.mutant.location.start.line - b.mutant.location.start.line,
  );
  return { workspace, missing: false, detected, undetected };
}

function describeMutant({ file, mutant }) {
  const where = \`\${file}:\${mutant.location.start.line}\`;
  const outcome = UNDETECTED[mutant.status];
  const replacement = mutant.replacement ?? "";
  return \`- \\\`\${where}\\\` \${mutant.mutatorName}, \${outcome}: replaced with \${code(replacement)}\`;
}

const results = WORKSPACES.map(readWorkspace);
const lines = [
  "## Mutation testing report",
  "",
  "Stryker changed the code in small ways (mutants) and ran the tests against each change. " +
    "The mutants below changed the code's behavior and no test failed: each marks a place " +
    "where a bug could slip through. Add or strengthen tests until they fail, then merge this " +
    "pull request to record the new score. Some mutants change nothing observable; skip those.",
  "",
];
if (process.env.GITHUB_SHA) {
  lines.push(\`Commit: \\\`\${process.env.GITHUB_SHA.slice(0, 7)}\\\`\`, "");
}
lines.push("| Workspace | Mutation score | Caught | Not caught |", "| --- | ---: | ---: | ---: |");
for (const result of results) {
  if (result.missing) {
    lines.push(\`| \${result.workspace} | no report | | |\`);
    continue;
  }
  const total = result.detected + result.undetected.length;
  lines.push(
    \`| \${result.workspace} | \${percent(result.detected, total)} | \${result.detected} | \${result.undetected.length} |\`,
  );
}
for (const result of results) {
  if (result.missing || result.undetected.length === 0) {
    continue;
  }
  lines.push("", \`### \${result.workspace}\`, "");
  lines.push(...result.undetected.slice(0, MAX_LISTED).map(describeMutant));
  const hidden = result.undetected.length - MAX_LISTED;
  if (hidden > 0) {
    lines.push(
      "",
      \`And \${hidden} more: see the mutation-report artifact of the workflow run for the full HTML report.\`,
    );
  }
}

const summary = \`\${lines.join("\\n")}\\n\`;
mkdirSync(dirname(SUMMARY_PATH), { recursive: true });
writeFileSync(SUMMARY_PATH, summary);
if (process.env.GITHUB_STEP_SUMMARY) {
  writeFileSync(process.env.GITHUB_STEP_SUMMARY, summary, { flag: "a" });
}
process.stdout.write(summary);
`;
