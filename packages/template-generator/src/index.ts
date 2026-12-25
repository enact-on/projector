export * from "./types";
export * from "./core/virtual-fs";
export * from "./core/template-processor";
export * from "./generator";
export { processPnpmWorkspaceConfig } from "./template-handlers/extras";
export { processAddonTemplates } from "./template-handlers/addons";
export { processI18nTemplates } from "./template-handlers/i18n";
export {
  ALL_WORKSPACE_PACKAGE_JSON_PATHS,
  CATALOG_PACKAGE_PATHS,
  WORKSPACE_APP_DIRS,
  WORKSPACE_PACKAGE_DIRS,
} from "./generators/workspace-paths";
export { planWorkspacePackage } from "./generators/workspace-package";
export type {
  PlanWorkspacePackageInput,
  PlanWorkspacePackageResult,
} from "./generators/workspace-package";
export {
  planResource,
  type PlanResourceInput,
  type PlanResourceResult,
} from "./generators/resource";
export { buildWorkspaceAppConfig, planWorkspaceApp } from "./generators/workspace-app";
export {
  appPlanningFilePaths,
  collectAppPlanningFiles,
  composeWorkspaceApp,
  type ComposeWorkspaceAppInput,
  type ComposeWorkspaceAppResult,
} from "./generators/compose-apps";
export {
  AUTH_PACKAGE_FILE,
  CORS_SOURCE_FILES,
  PORT_CONFIG_FILES,
  SERVER_ENV_FILES,
  SERVER_ENV_SCHEMA_FILE,
  SERVER_ENV_RUNTIME_FILE,
} from "./generators/workspace-app-wiring";
export { ALCHEMY_RUN_FILE } from "./generators/workspace-app-alchemy";
export type {
  PlanWorkspaceAppInput,
  PlanWorkspaceAppResult,
  WorkspaceAppKind,
} from "./generators/workspace-app";
export { processAddonsDeps } from "./processors/addons-deps";
export { processI18nDeps } from "./processors/i18n-deps";
export { processPwaPlugins } from "./processors/pwa-plugins";
export { processNxConfig } from "./processors/nx-generator";
export { processOxlintConfig } from "./processors/oxlint-generator";
export {
  DESIGN_CHECK_COMMAND,
  DESIGN_CHECK_SCRIPT_PATH,
  DESIGN_MD_PATH,
  parseGlobalsCss,
  processDesignSystem,
  renderDesignMd,
} from "./processors/design-md-generator";
export {
  STYLELINT_COMMAND,
  STYLELINT_CONFIG_FILE,
  STYLELINT_SCRIPT,
} from "./processors/stylelint-config";
export { processTurboConfig } from "./processors/turbo-generator";
export { addSentryToSvelteKitHooks, removeSentryFromSvelteKitHooks } from "./processors/telemetry";
export { processVitePlusConfig } from "./processors/vite-plus-generator";
export { patchTestingTaskRunnerConfig, processTestingAddons } from "./processors/testing";
export { CI_WORKFLOW_PATH, processGithubActions } from "./processors/github-actions";
export { processMutationTesting } from "./processors/mutation-testing";
export { processPackageConfigs, processVercelConfig } from "./post-process";
export { writeBtsConfigToVfs } from "./bts-config";

export { EMBEDDED_TEMPLATES, TEMPLATE_COUNT } from "./templates.generated";
export { dependencyVersionMap, type AvailableDependencies } from "./utils/add-deps";
export {
  DATABASE_OWNER_KEY,
  databaseEnvApp,
  databaseLoginUrl,
  usesDatabaseLogin,
} from "./utils/database-login";
export { generateReproducibleCommand } from "./utils/reproducible-command";
export { PROJECTOR_CLI, projectorCommand } from "./utils/projector-cli";

export { processNpmScriptApprovals } from "./post-process/package-configs";
