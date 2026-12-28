import path from "node:path";

import { Result } from "better-result";
import fs from "fs-extra";

import { addPackageDependency } from "../../utils/add-package-deps";
import { AddonSetupError } from "../../utils/errors";

/**
 * Both tools skip files whose content and configuration did not change. That is only safe while
 * no rule reads other files: a rule that needs types can change its result in an untouched file.
 */
const PRETTIER_CACHE = "--cache --cache-strategy content";
const ESLINT_CACHE = `${PRETTIER_CACHE} --cache-location node_modules/.cache/eslint/`;

export async function setupEslint(projectDir: string): Promise<Result<void, AddonSetupError>> {
  return Result.tryPromise({
    try: async () => {
      await addPackageDependency({
        devDependencies: [
          "eslint",
          "@eslint/js",
          "typescript-eslint",
          "eslint-config-prettier",
          "prettier",
          "globals",
        ],
        projectDir,
      });

      const packageJsonPath = path.join(projectDir, "package.json");
      if (await fs.pathExists(packageJsonPath)) {
        const packageJson = await fs.readJson(packageJsonPath);

        packageJson.scripts = {
          ...packageJson.scripts,
          check: `eslint --fix ${ESLINT_CACHE} . && prettier --write ${PRETTIER_CACHE} .`,
          "check:ci": `eslint ${ESLINT_CACHE} . && prettier --check ${PRETTIER_CACHE} .`,
        };

        await fs.writeJson(packageJsonPath, packageJson, { spaces: 2 });
      }
    },
    catch: (error) =>
      new AddonSetupError({
        addon: "eslint",
        message: `Failed to set up eslint: ${error instanceof Error ? error.message : String(error)}`,
        cause: error,
      }),
  });
}
