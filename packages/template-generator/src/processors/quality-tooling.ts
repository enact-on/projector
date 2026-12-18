import type { ProjectConfig } from "@better-t-stack/types";

import type { JsonValue } from "../core/json-types";
import type { VirtualFileSystem } from "../core/virtual-fs";
import { addPackageDependency } from "../utils/add-deps";
import { ARCHITECTURE_CONFIG_FILE } from "./architecture-lint";
import { DESIGN_CHECK_COMMAND, DESIGN_CHECK_SCRIPT_PATH } from "./design-md-generator";
import { STYLELINT_COMMAND, STYLELINT_SCRIPT } from "./stylelint-config";

type RootPackageJson = { scripts?: Record<string, string>; [key: string]: JsonValue | undefined };

function addRootScripts(vfs: VirtualFileSystem, scripts: Record<string, string>): void {
  const pkg = vfs.readJson<RootPackageJson>("package.json");
  if (!pkg) return;
  pkg.scripts = { ...pkg.scripts, ...scripts };
  vfs.writeJson("package.json", pkg);
}

/**
 * Installs the git hooks on every install. Lefthook's own postinstall does not run when pnpm
 * restores it from the side-effects cache or when Bun blocks lifecycle scripts, so a fresh clone
 * never got hooks. `lefthook install` fails outside a git repository (a project created without
 * git), which must not fail the install; `|| exit 0` works in sh, cmd and Bun's shell.
 */
const LEFTHOOK_INSTALL = "lefthook install || exit 0";

/** The Oxlint config the anti-slop addon writes; it holds only the anti-slop rules. */
export const ANTI_SLOP_CONFIG_FILE = ".oxlintrc.anti-slop.json";

/** Runs `step` as part of the root `lint` script, after whatever `lint` already runs. */
function addLintStep(vfs: VirtualFileSystem, step: string): void {
  const pkg = vfs.readJson<RootPackageJson>("package.json");
  if (!pkg) return;
  const current = pkg.scripts?.lint;
  if (current?.includes(step)) return;
  addRootScripts(vfs, { lint: current ? `${current} && ${step}` : step });
}

function addPrepareStep(vfs: VirtualFileSystem, step: string): void {
  const pkg = vfs.readJson<RootPackageJson>("package.json");
  if (!pkg) return;
  const current = pkg.scripts?.prepare;
  if (current?.includes(step)) return;
  addRootScripts(vfs, { prepare: current ? `${current} && ${step}` : step });
}

/**
 * Dependencies and scripts for the code-quality addons (lefthook, commitlint, JS Boundaries,
 * dependency-cruiser, knip, anti-slop, Stylelint, bundle analysis). Runs on project creation and on `add`,
 * where `config.addons` holds only the addons being added.
 */
export function processQualityToolingDeps(vfs: VirtualFileSystem, config: ProjectConfig): void {
  if (config.addons.includes("lefthook")) {
    addPackageDependency({ vfs, packagePath: "package.json", devDependencies: ["lefthook"] });
    addPrepareStep(vfs, LEFTHOOK_INSTALL);
  }

  if (config.addons.includes("commitlint")) {
    addPackageDependency({
      vfs,
      packagePath: "package.json",
      // @commitlint/types backs the config's JSDoc type annotation.
      devDependencies: ["@commitlint/cli", "@commitlint/config-conventional", "@commitlint/types"],
    });
  }

  if (config.addons.includes("dependency-cruiser")) {
    addPackageDependency({
      vfs,
      packagePath: "package.json",
      devDependencies: ["dependency-cruiser"],
    });
    addRootScripts(vfs, { "lint:deps": "node scripts/check-deps.mjs" });
  }

  if (config.addons.includes("knip")) {
    addPackageDependency({ vfs, packagePath: "package.json", devDependencies: ["knip"] });
    addRootScripts(vfs, { "lint:unused": "knip" });
  }

  if (config.addons.includes("anti-slop")) {
    // The rules load as an Oxlint JS plugin, which imports @oxlint/plugins at runtime.
    addPackageDependency({
      vfs,
      packagePath: "package.json",
      devDependencies: ["oxlint", "@oxlint/plugins"],
    });
    // Its own config file, so the oxlint addon's `.oxlintrc.json` and Ultracite's stay untouched.
    addRootScripts(vfs, { "lint:slop": `oxlint -c ${ANTI_SLOP_CONFIG_FILE}` });
    addLintStep(vfs, `${config.packageManager} run lint:slop`);
  }

  if (config.addons.includes("stylelint")) {
    addPackageDependency({
      vfs,
      packagePath: "package.json",
      devDependencies: ["stylelint", "stylelint-config-standard", "stylelint-order"],
    });
    // On `add`, a project created with a lint addon already has DESIGN.md's token check.
    const designCheck = vfs.exists(DESIGN_CHECK_SCRIPT_PATH) ? ` && ${DESIGN_CHECK_COMMAND}` : "";
    addRootScripts(vfs, { [STYLELINT_SCRIPT]: `${STYLELINT_COMMAND}${designCheck}` });
    addLintStep(vfs, `${config.packageManager} run ${STYLELINT_SCRIPT}`);
  }

  if (config.addons.includes("boundaries")) {
    addPackageDependency({
      vfs,
      packagePath: "package.json",
      devDependencies: [
        "eslint",
        "@typescript-eslint/parser",
        "eslint-plugin-boundaries",
        "eslint-import-resolver-typescript",
      ],
    });
    addRootScripts(vfs, {
      "lint:architecture": `eslint --config ${ARCHITECTURE_CONFIG_FILE} .`,
    });
  }
}
