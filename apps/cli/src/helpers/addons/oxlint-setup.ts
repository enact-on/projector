import path from "node:path";

import { DESIGN_CHECK_COMMAND, DESIGN_CHECK_SCRIPT_PATH } from "@better-t-stack/template-generator";
import { Result } from "better-result";
import { $ } from "execa";
import fs from "fs-extra";

import type { PackageManager } from "../../types";
import { addPackageDependency } from "../../utils/add-package-deps";
import { AddonSetupError } from "../../utils/errors";
import { shouldSkipExternalCommands } from "../../utils/external-commands";
import { getPackageExecutionArgs } from "../../utils/package-runner";
import { createSpinner } from "../../utils/terminal-output";

export async function setupOxlint(
  projectDir: string,
  packageManager: PackageManager,
): Promise<Result<void, AddonSetupError>> {
  return Result.tryPromise({
    try: async () => {
      await addPackageDependency({
        devDependencies: ["oxlint", "oxfmt"],
        projectDir,
      });

      const packageJsonPath = path.join(projectDir, "package.json");
      if (await fs.pathExists(packageJsonPath)) {
        const packageJson = await fs.readJson(packageJsonPath);

        // Projects with the shared UI package get a DESIGN.md token check; run it
        // last so it sees the formatted file.
        const hasDesignCheck = await fs.pathExists(path.join(projectDir, DESIGN_CHECK_SCRIPT_PATH));
        const designCheck = hasDesignCheck ? ` && ${DESIGN_CHECK_COMMAND}` : "";
        packageJson.scripts = {
          ...packageJson.scripts,
          check: `oxlint && oxfmt --write${designCheck}`,
          "check:ci": `oxlint && oxfmt --check${designCheck}`,
        };

        await fs.writeJson(packageJsonPath, packageJson, { spaces: 2 });
      }

      if (shouldSkipExternalCommands()) {
        return;
      }

      const s = createSpinner();

      try {
        s.start("Initializing oxfmt...");

        const oxfmtArgs = getPackageExecutionArgs(packageManager, "oxfmt@latest --init");
        await $({ cwd: projectDir, env: { CI: "true" } })`${oxfmtArgs}`;

        s.stop("oxfmt initialized successfully!");
      } catch (error) {
        s.stop("Failed to initialize oxfmt");
        throw error;
      }
    },
    catch: (error) =>
      new AddonSetupError({
        addon: "oxlint",
        message: `Failed to set up oxlint: ${error instanceof Error ? error.message : String(error)}`,
        cause: error,
      }),
  });
}
