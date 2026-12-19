import { expect } from "bun:test";
import { randomBytes } from "node:crypto";
import path from "node:path";

import { execa } from "execa";
import fs from "fs-extra";

import {
  adaptBiomeConfigToScaffold,
  buildUltraciteInitArgs,
  getUltraciteFrameworks,
  pinLatestDependencies,
  readArchitectureLintPackages,
  restoreArchitectureLintPackages,
} from "../../src/helpers/addons/ultracite-setup";
import { formatOutput, runCommand } from "./harness";
import type { SelectedBuildSample } from "./samples";

async function runScriptExpectingFailure(
  sample: SelectedBuildSample,
  projectDir: string,
  script: string,
) {
  const result = await execa(sample.packageManager, ["run", script], {
    cwd: projectDir,
    all: true,
    reject: false,
    env: { ...process.env, CI: "1" },
  });
  expect(result.exitCode, formatOutput(result.all)).not.toBe(0);
  return result.all ?? "";
}

/**
 * JS Boundaries: the generated architecture rules pass on the scaffold and reject an
 * import that crosses a layer.
 */
export async function validateArchitectureLint(sample: SelectedBuildSample, projectDir: string) {
  if (!sample.config.addons?.includes("boundaries")) return;

  const scope = `@${path.basename(projectDir)}`;
  // Tests and e2e fixtures may reach across layers to set up state; the rules skip them.
  const fixtures = (await fs.pathExists(path.join(projectDir, "packages/db/package.json")))
    ? [
        path.join(projectDir, "apps/web/e2e/architecture-fixture.ts"),
        path.join(projectDir, "apps/web/src/architecture-fixture.test.ts"),
      ]
    : [];
  for (const fixture of fixtures) {
    await fs.outputFile(
      fixture,
      `import * as database from "${scope}/db";\nexport const fixture = database;\n`,
    );
  }
  try {
    await runCommand(sample.name, projectDir, sample.packageManager, ["run", "lint:architecture"]);
  } finally {
    for (const fixture of fixtures) await fs.remove(fixture);
  }

  const probe = path.join(projectDir, "packages/db/src/architecture-probe.ts");
  await fs.outputFile(probe, `import { auth } from "${scope}/auth";\nexport const probe = auth;\n`);
  try {
    const output = await runScriptExpectingFailure(sample, projectDir, "lint:architecture");
    expect(output).toContain("packages/db is the bottom layer");
    expect(output).toContain("architecture-probe.ts");
  } finally {
    await fs.remove(probe);
  }

  // With auth, publicProcedure is allowed only in routers/public.ts.
  const { api, auth } = sample.config;
  if ((api !== "orpc" && api !== "trpc") || (auth !== "better-auth" && auth !== "clerk")) return;
  const guardProbe = path.join(projectDir, "packages/api/src/routers/guard-probe.ts");
  await fs.outputFile(
    guardProbe,
    `import { publicProcedure } from "../index";\nexport const probe = publicProcedure;\n`,
  );
  try {
    const output = await runScriptExpectingFailure(sample, projectDir, "lint:architecture");
    expect(output).toContain("publicProcedure skips the sign-in check");
    expect(output).toContain("guard-probe.ts");
  } finally {
    await fs.remove(guardProbe);
  }
}

/**
 * dependency-cruiser: every workspace passes as scaffolded, and an import cycle fails.
 */
export async function validateDependencyCruiser(sample: SelectedBuildSample, projectDir: string) {
  if (!sample.config.addons?.includes("dependency-cruiser")) return;

  await runCommand(sample.name, projectDir, sample.packageManager, ["run", "lint:deps"]);

  const first = path.join(projectDir, "packages/api/src/cycle-probe-a.ts");
  const second = path.join(projectDir, "packages/api/src/cycle-probe-b.ts");
  await fs.outputFile(first, 'import { b } from "./cycle-probe-b";\nexport const a = () => b;\n');
  await fs.outputFile(second, 'import { a } from "./cycle-probe-a";\nexport const b = () => a;\n');
  try {
    const output = await runScriptExpectingFailure(sample, projectDir, "lint:deps");
    expect(output).toContain("no-circular");
  } finally {
    await fs.remove(first);
    await fs.remove(second);
  }
}

/**
 * Knip: the scaffold has no unused files, exports or unlisted dependencies, and an
 * orphaned module fails.
 */
export async function validateKnip(sample: SelectedBuildSample, projectDir: string) {
  if (!sample.config.addons?.includes("knip")) return;

  await runCommand(sample.name, projectDir, sample.packageManager, ["run", "lint:unused"]);

  const orphan = path.join(projectDir, "apps/web/src/lib/knip-probe.ts");
  await fs.outputFile(orphan, "export const orphan = 1;\n");
  try {
    const output = await runScriptExpectingFailure(sample, projectDir, "lint:unused");
    expect(output).toContain("Unused files");
    expect(output).toContain("knip-probe.ts");
  } finally {
    await fs.remove(orphan);
  }
}

/**
 * Stylelint: every stylesheet the scaffold ships passes `lint:css` (and, with the shared UI
 * package, DESIGN.md's token check), and raw colors or undefined tokens fail it.
 */
export async function validateStylelint(sample: SelectedBuildSample, projectDir: string) {
  if (!sample.config.addons?.includes("stylelint")) return;

  await runCommand(sample.name, projectDir, sample.packageManager, ["run", "lint:css"]);

  const probe = path.join(projectDir, "apps/web/src/stylelint-probe.css");
  await fs.outputFile(
    probe,
    ".probe {\n  background: var(--background);\n  color: #fff;\n  outline-color: var(--not-a-token);\n}\n",
  );
  try {
    const output = await runScriptExpectingFailure(sample, projectDir, "lint:css");
    expect(output).toContain("stylelint-probe.css");
    expect(output).toContain("value-type-custom-property-required-list");
    expect(output).toContain('Unknown custom property "--not-a-token"');
    // `--background` comes from the shared UI theme, a reference file.
    expect(output).not.toContain('Unknown custom property "--background"');
  } finally {
    await fs.remove(probe);
  }
}

/**
 * anti-slop: the scaffold passes `lint`, which runs `lint:slop`, and a chained type assertion
 * fails it.
 */
export async function validateAntiSlop(sample: SelectedBuildSample, projectDir: string) {
  if (!sample.config.addons?.includes("anti-slop")) return;

  // Samples are generated without git inside Projector's checkout, whose .gitignore covers the
  // smoke directory; Oxlint applies it unless the project is a repository of its own.
  if (!(await fs.pathExists(path.join(projectDir, ".git")))) {
    await execa("git", ["init", "--quiet"], { cwd: projectDir });
  }
  await runCommand(sample.name, projectDir, sample.packageManager, ["run", "lint"]);

  const probe = path.join(projectDir, "packages/api/src/slop-probe.ts");
  await fs.outputFile(probe, 'export const probe = ("1" as unknown as number) + 1;\n');
  try {
    const output = await runScriptExpectingFailure(sample, projectDir, "lint:slop");
    expect(output).toContain("no-chained-type-assertions");
    expect(output).toContain("slop-probe.ts");
  } finally {
    await fs.remove(probe);
  }
}

/**
 * stryker: the API suite runs against every mutant, the report script summarizes the run,
 * and the scaffold's tests catch some mutants.
 */
export async function validateMutationTesting(sample: SelectedBuildSample, projectDir: string) {
  if (!sample.config.addons?.includes("stryker")) return;

  await runCommand(sample.name, projectDir, sample.packageManager, ["run", "test:mutation"]);
  expect(
    await fs.pathExists(path.join(projectDir, "packages/api/reports/mutation/mutation.html")),
  ).toBe(true);
  await runCommand(sample.name, projectDir, sample.packageManager, ["run", "test:mutation:report"]);
  const summary = await fs.readFile(path.join(projectDir, "reports/mutation-summary.md"), "utf8");
  expect(summary).toMatch(/\| packages\/api \| \d+\.\d% \| [1-9]\d* \|/);
}

/**
 * bundle-analyzer: the scaffold fits its client JS budget, `analyze` writes a report, and
 * an incompressible payload pulled into the client entry breaks the budget.
 */
export async function validateBundleAnalyzer(sample: SelectedBuildSample, projectDir: string) {
  if (!sample.config.addons?.includes("bundle-analyzer")) return;
  if (!sample.config.frontend?.includes("tanstack-router")) return;

  await runCommand(sample.name, projectDir, sample.packageManager, ["run", "size"]);
  await runCommand(sample.name, projectDir, sample.packageManager, ["run", "analyze"]);
  expect(await fs.pathExists(path.join(projectDir, "apps/web/stats/client.html"))).toBe(true);

  const entry = path.join(projectDir, "apps/web/src/main.tsx");
  const probe = path.join(projectDir, "apps/web/src/size-probe.ts");
  const original = await fs.readFile(entry, "utf8");
  // Random bytes do not compress, so 600 kB of them exceeds any scaffold budget. The entry
  // logs the payload itself: the minifier folds `payload.length` to a constant and drops it.
  const payload = randomBytes(450_000).toString("base64");
  await fs.outputFile(probe, `export const payload = "${payload}";\n`);
  await fs.writeFile(
    entry,
    `import { payload } from "./size-probe";\nconsole.debug(payload);\n${original}`,
  );
  try {
    const output = await runScriptExpectingFailure(sample, projectDir, "size");
    expect(output).toContain("Size limit");
  } finally {
    await fs.writeFile(entry, original);
    await fs.remove(probe);
  }
}

/**
 * Before install: `ultracite init` with the arguments `create` uses (biome, the stack's
 * presets), then the CLI's own adjustments to the config it writes.
 */
export async function setupUltraciteForSample(sample: SelectedBuildSample, projectDir: string) {
  if (!sample.checks.includes("lint-clean")) return;
  const args = buildUltraciteInitArgs({
    packageManager: sample.packageManager,
    linter: "biome",
    frameworks: getUltraciteFrameworks({
      frontend: sample.config.frontend ?? [],
      addons: sample.config.addons ?? [],
      orm: sample.config.orm ?? "none",
    }),
    editors: [],
    agents: [],
    hooks: [],
    gitHooks: [],
  });
  const architectureLint = await readArchitectureLintPackages(projectDir);
  await runCommand(sample.name, projectDir, args[0]!, args.slice(1));
  await restoreArchitectureLintPackages(projectDir, architectureLint);
  await pinLatestDependencies(projectDir);
  await adaptBiomeConfigToScaffold(projectDir);
}

/**
 * After install: `ultracite fix` as `create` runs it, then `ultracite check` must pass.
 * Samples skip the CLI's external commands, so this runs `fix` itself. `fix` exits
 * non-zero while findings it cannot fix remain; `check` reports those.
 */
export async function validateLintClean(sample: SelectedBuildSample, projectDir: string) {
  if (!sample.checks.includes("lint-clean")) return;
  const [bin, ...prefix] =
    sample.packageManager === "pnpm"
      ? ["pnpm", "exec"]
      : sample.packageManager === "bun"
        ? ["bunx"]
        : ["npx"];
  await execa(bin!, [...prefix, "ultracite", "fix"], {
    cwd: projectDir,
    reject: false,
    env: { ...process.env, CI: "true" },
  });
  await runCommand(sample.name, projectDir, bin!, [...prefix, "ultracite", "check"]);
}
