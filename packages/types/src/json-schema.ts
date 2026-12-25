import { z } from "zod";

import {
  DatabaseSchema,
  ORMSchema,
  BackendSchema,
  RuntimeSchema,
  FrontendSchema,
  AddonsSchema,
  PackageManagerSchema,
  DatabaseSetupSchema,
  APISchema,
  AuthSchema,
  PaymentsSchema,
  EmailRendererSchema,
  EmailDeploySchema,
  I18nSchema,
  I18nOptionsSchema,
  WebDeploySchema,
  ServerDeploySchema,
  DirectoryConflictSchema,
  TemplateSchema,
  AddonOptionsSchema,
  DbSetupOptionsSchema,
  CreateInputSchema,
  AddInputSchema,
  ScaffoldAppInputSchema,
  ScaffoldPackageInputSchema,
  ScaffoldResourceInputSchema,
  UpdateInputSchema,
  GenerateInputSchema,
  ProjectConfigSchema,
  BetterTStackConfigSchema,
  BetterTStackConfigFileSchema,
  InitResultSchema,
  ShadcnConfigSchema,
} from "./schemas";

// Generate JSON schemas for each type
export function getDatabaseJsonSchema() {
  return z.toJSONSchema(DatabaseSchema);
}

export function getORMJsonSchema() {
  return z.toJSONSchema(ORMSchema);
}

export function getBackendJsonSchema() {
  return z.toJSONSchema(BackendSchema);
}

export function getRuntimeJsonSchema() {
  return z.toJSONSchema(RuntimeSchema);
}

export function getFrontendJsonSchema() {
  return z.toJSONSchema(FrontendSchema);
}

export function getAddonsJsonSchema() {
  return z.toJSONSchema(AddonsSchema);
}

export function getPackageManagerJsonSchema() {
  return z.toJSONSchema(PackageManagerSchema);
}

export function getDatabaseSetupJsonSchema() {
  return z.toJSONSchema(DatabaseSetupSchema);
}

export function getAPIJsonSchema() {
  return z.toJSONSchema(APISchema);
}

export function getAuthJsonSchema() {
  return z.toJSONSchema(AuthSchema);
}

export function getPaymentsJsonSchema() {
  return z.toJSONSchema(PaymentsSchema);
}

export function getI18nJsonSchema() {
  return z.toJSONSchema(I18nSchema);
}

export function getI18nOptionsJsonSchema() {
  return z.toJSONSchema(I18nOptionsSchema);
}

export function getEmailRendererJsonSchema() {
  return z.toJSONSchema(EmailRendererSchema);
}

export function getEmailDeployJsonSchema() {
  return z.toJSONSchema(EmailDeploySchema);
}

export function getWebDeployJsonSchema() {
  return z.toJSONSchema(WebDeploySchema);
}

export function getServerDeployJsonSchema() {
  return z.toJSONSchema(ServerDeploySchema);
}

export function getDirectoryConflictJsonSchema() {
  return z.toJSONSchema(DirectoryConflictSchema);
}

export function getTemplateJsonSchema() {
  return z.toJSONSchema(TemplateSchema);
}

export function getAddonOptionsJsonSchema() {
  return z.toJSONSchema(AddonOptionsSchema);
}

export function getDbSetupOptionsJsonSchema() {
  return z.toJSONSchema(DbSetupOptionsSchema);
}

export function getCreateInputJsonSchema() {
  return z.toJSONSchema(CreateInputSchema);
}

export function getAddInputJsonSchema() {
  return z.toJSONSchema(AddInputSchema);
}

export function getScaffoldAppInputJsonSchema() {
  return z.toJSONSchema(ScaffoldAppInputSchema);
}

export function getScaffoldPackageInputJsonSchema() {
  return z.toJSONSchema(ScaffoldPackageInputSchema);
}

export function getScaffoldResourceInputJsonSchema() {
  return z.toJSONSchema(ScaffoldResourceInputSchema);
}

export function getUpdateInputJsonSchema() {
  return z.toJSONSchema(UpdateInputSchema);
}

export function getGenerateInputJsonSchema() {
  return z.toJSONSchema(GenerateInputSchema);
}

export function getProjectConfigJsonSchema() {
  return z.toJSONSchema(ProjectConfigSchema);
}

export function getBetterTStackConfigJsonSchema() {
  return z.toJSONSchema(BetterTStackConfigSchema);
}

export function getBetterTStackConfigFileJsonSchema() {
  return z.toJSONSchema(BetterTStackConfigFileSchema, { target: "draft-7" });
}

export function getInitResultJsonSchema() {
  return z.toJSONSchema(InitResultSchema);
}

export function getShadcnConfigJsonSchema() {
  return z.toJSONSchema(ShadcnConfigSchema);
}

// Get all JSON schemas as a single object
export function getAllJsonSchemas() {
  return {
    database: getDatabaseJsonSchema(),
    orm: getORMJsonSchema(),
    backend: getBackendJsonSchema(),
    runtime: getRuntimeJsonSchema(),
    frontend: getFrontendJsonSchema(),
    addons: getAddonsJsonSchema(),
    packageManager: getPackageManagerJsonSchema(),
    databaseSetup: getDatabaseSetupJsonSchema(),
    api: getAPIJsonSchema(),
    auth: getAuthJsonSchema(),
    payments: getPaymentsJsonSchema(),
    emailRenderer: getEmailRendererJsonSchema(),
    emailDeploy: getEmailDeployJsonSchema(),
    i18n: getI18nJsonSchema(),
    i18nOptions: getI18nOptionsJsonSchema(),
    webDeploy: getWebDeployJsonSchema(),
    serverDeploy: getServerDeployJsonSchema(),
    directoryConflict: getDirectoryConflictJsonSchema(),
    template: getTemplateJsonSchema(),
    addonOptions: getAddonOptionsJsonSchema(),
    dbSetupOptions: getDbSetupOptionsJsonSchema(),
    createInput: getCreateInputJsonSchema(),
    addInput: getAddInputJsonSchema(),
    scaffoldAppInput: getScaffoldAppInputJsonSchema(),
    scaffoldPackageInput: getScaffoldPackageInputJsonSchema(),
    scaffoldResourceInput: getScaffoldResourceInputJsonSchema(),
    generateInput: getGenerateInputJsonSchema(),
    updateInput: getUpdateInputJsonSchema(),
    projectConfig: getProjectConfigJsonSchema(),
    betterTStackConfig: getBetterTStackConfigJsonSchema(),
    betterTStackConfigFile: getBetterTStackConfigFileJsonSchema(),
    initResult: getInitResultJsonSchema(),
    shadcnConfig: getShadcnConfigJsonSchema(),
  };
}
