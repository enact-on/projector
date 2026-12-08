import { expect } from "bun:test";
import path from "node:path";

import { execa } from "execa";
import fs from "fs-extra";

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

  await runCommand(sample.name, projectDir, sample.packageManager, ["run", "lint:architecture"]);

  const scope = `@${path.basename(projectDir)}`;
  const probe = path.join(projectDir, "packages/db/src/architecture-probe.ts");
  await fs.outputFile(probe, `import { auth } from "${scope}/auth";\nexport const probe = auth;\n`);
  try {
    const output = await runScriptExpectingFailure(sample, projectDir, "lint:architecture");
    expect(output).toContain("packages/db is the bottom layer");
    expect(output).toContain("architecture-probe.ts");
  } finally {
    await fs.remove(probe);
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
