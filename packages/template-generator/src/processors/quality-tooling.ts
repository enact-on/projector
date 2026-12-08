import type { ProjectConfig } from "@better-t-stack/types";

import type { VirtualFileSystem } from "../core/virtual-fs";
import { addPackageDependency } from "../utils/add-deps";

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
      devDependencies: ["@commitlint/cli", "@commitlint/config-conventional"],
    });
  }
}
