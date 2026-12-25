import type { ProjectConfig } from "@better-t-stack/types";

import type { VirtualFileSystem } from "../core/virtual-fs";
import { processAddonsDeps } from "./addons-deps";
import { processAgentsMd } from "./agents-md";
import { processAiAddonDeps } from "./ai-addons";
import { processAlchemyPlugins } from "./alchemy-plugins";
import { processApiDeps } from "./api-deps";
import { processAuthAddonDeps } from "./auth-addon-deps";
import { processAuthDeps } from "./auth-deps";
import { processAuthPlugins } from "./auth-plugins";
import { processBackendDeps } from "./backend-deps";
import { processDatabaseDeps } from "./db-deps";
import { processDeployDeps } from "./deploy-deps";
import { processEnvDeps } from "./env-deps";
import { processEnvVariables } from "./env-vars";
import { processExampleFeatureDeps } from "./example-feature";
import { processFrontendDeps } from "./frontend-deps";
import { processGithubActions } from "./github-actions";
import { processI18nDeps } from "./i18n-deps";
import { processInfraDeps } from "./infra-deps";
import { processMutationTesting } from "./mutation-testing";
import { processNxConfig } from "./nx-generator";
import { processOneSignalDeps } from "./onesignal";
import { processOxlintConfig } from "./oxlint-generator";
import { processPaymentsDeps } from "./payments-deps";
import { processPortlessMode } from "./portless";
import { processPwaPlugins } from "./pwa-plugins";
import { processReadme } from "./readme-generator";
import { processRuntimeDeps } from "./runtime-deps";
import { processTelemetryDeps } from "./telemetry";
import { processTestingAddons } from "./testing";
import { processTurboConfig } from "./turbo-generator";
import { processVitePlusConfig } from "./vite-plus-generator";
import { processWorkspaceDeps } from "./workspace-deps";

export function processDependencies(vfs: VirtualFileSystem, config: ProjectConfig): void {
  processWorkspaceDeps(vfs, config);
  processFrontendDeps(vfs, config);
  processEnvDeps(vfs, config);
  processInfraDeps(vfs, config);
  processDatabaseDeps(vfs, config);
  processBackendDeps(vfs, config);
  processRuntimeDeps(vfs, config);
  processApiDeps(vfs, config);
  processAuthDeps(vfs, config);
  processPaymentsDeps(vfs, config);
  processAuthAddonDeps(vfs, config);
  processI18nDeps(vfs, config);
  processDeployDeps(vfs, config);
  processAddonsDeps(vfs, config);
  processExampleFeatureDeps(vfs, config);
  processTelemetryDeps(vfs, config);
  processOneSignalDeps(vfs, config);
  processAiAddonDeps(vfs, config);
  processTurboConfig(vfs, config);
  processNxConfig(vfs, config);
  processVitePlusConfig(vfs, config);
  processOxlintConfig(vfs, config);
  processTestingAddons(vfs, config);
  if (config.addons.includes("stryker")) processMutationTesting(vfs, config);
}

export {
  processAddonsDeps,
  processApiDeps,
  processAuthDeps,
  processBackendDeps,
  processDatabaseDeps,
  processDeployDeps,
  processEnvDeps,
  processFrontendDeps,
  processI18nDeps,
  processInfraDeps,
  processPaymentsDeps,
  processAuthAddonDeps,
  processPortlessMode,
  processNxConfig,
  processOxlintConfig,
  processAgentsMd,
  processGithubActions,
  processReadme,
  processRuntimeDeps,
  processTurboConfig,
  processVitePlusConfig,
  processWorkspaceDeps,
  processAuthPlugins,
  processAlchemyPlugins,
  processPwaPlugins,
  processEnvVariables,
  processTestingAddons,
};
