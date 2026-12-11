import type { ProjectConfig } from "@better-t-stack/types";

import type { JsonValue } from "../core/json-types";
import type { VirtualFileSystem } from "../core/virtual-fs";
import { addPackageDependency } from "../utils/add-deps";
import { ARCHITECTURE_CONFIG_FILE } from "./architecture-lint";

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

function addPrepareStep(vfs: VirtualFileSystem, step: string): void {
  const pkg = vfs.readJson<RootPackageJson>("package.json");
  if (!pkg) return;
  const current = pkg.scripts?.prepare;
  if (current?.includes(step)) return;
  addRootScripts(vfs, { prepare: current ? `${current} && ${step}` : step });
}

/**
 * Dependencies and scripts for the code-quality addons (lefthook, commitlint, JS Boundaries,
 * dependency-cruiser, knip, bundle analysis). Runs on project creation and on `add`,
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
