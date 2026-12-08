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
 * Dependencies and scripts for the code-quality addons (commitlint, JS Boundaries,
 * dependency-cruiser, knip, bundle analysis). Runs on project creation and on `add`,
 * where `config.addons` holds only the addons being added.
 */
export function processQualityToolingDeps(vfs: VirtualFileSystem, config: ProjectConfig): void {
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
