import path from "node:path";

import { Result } from "better-result";
import fs from "fs-extra";
import z from "zod";

import { readBtsConfig } from "../../utils/bts-config";
import { withoutRetiredSelections } from "../../utils/retired-selections";

const packageIdentitySchema = z.object({ name: z.string().optional() });

export async function detectProjectConfig(projectDir: string) {
  projectDir = path.resolve(projectDir);
  const result = await Result.tryPromise({
    try: async () => {
      const btsConfig = await readBtsConfig(projectDir);
      if (btsConfig) {
        // Workspace imports keep their original scope even if the folder is renamed.
        const configPackagePath = path.join(projectDir, "packages/config/package.json");
        const configPackage = (await fs.pathExists(configPackagePath))
          ? packageIdentitySchema.parse(await fs.readJson(configPackagePath))
          : undefined;
        const rootPackagePath = path.join(projectDir, "package.json");
        const rootPackage = (await fs.pathExists(rootPackagePath))
          ? packageIdentitySchema.parse(await fs.readJson(rootPackagePath))
          : undefined;
        const scope = configPackage?.name
          ? /^@([^/]+)\/config$/.exec(configPackage.name)?.[1]
          : undefined;
        const { config: current, retired } = withoutRetiredSelections({
          addons: btsConfig.addons,
          backend: btsConfig.backend,
          webDeploy: btsConfig.webDeploy,
          serverDeploy: btsConfig.serverDeploy,
          dbSetup: btsConfig.dbSetup,
        });
        return {
          projectDir,
          /** Selections bts.jsonc records that this CLI no longer generates (folded to "none"). */
          retiredSelections: retired,
          projectName: scope || rootPackage?.name || path.basename(projectDir),
          addonOptions: btsConfig.addonOptions,
          dbSetupOptions: btsConfig.dbSetupOptions,
          shadcn: btsConfig.shadcn,
          database: btsConfig.database,
          orm: btsConfig.orm,
          backend: btsConfig.backend,
          runtime: btsConfig.runtime,
          frontend: btsConfig.frontend,
          addons: current.addons,
          auth: btsConfig.auth,
          payments: btsConfig.payments,
          emailRenderer: btsConfig.emailRenderer ?? "none",
          emailDeploy: btsConfig.emailDeploy ?? "none",
          i18n: btsConfig.i18n,
          i18nOptions: btsConfig.i18nOptions,
          packageManager: btsConfig.packageManager,
          dbSetup: current.dbSetup,
          api: btsConfig.api,
          webDeploy: current.webDeploy,
          serverDeploy: current.serverDeploy,
          portless: btsConfig.portless,
          userRoles: btsConfig.userRoles,
          rls: btsConfig.rls,
          separateSessions: btsConfig.separateSessions,
        };
      }

      return null;
    },
    catch: () => null,
  });

  return result.isOk() ? result.value : null;
}

export async function isBetterTStackProject(projectDir: string): Promise<boolean> {
  const result = await Result.tryPromise({
    try: () => fs.pathExists(path.join(projectDir, "bts.jsonc")),
    catch: () => false,
  });

  return result.isOk() ? result.value : false;
}
