import type { z } from "zod";

import type {
  DatabaseSchema,
  ORMSchema,
  BackendSchema,
  RuntimeSchema,
  ServerComputeSchema,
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
  ProjectNameSchema,
  CreateInputSchema,
  AddInputSchema,
  AppKindSchema,
  ScaffoldAppInputSchema,
  ScaffoldPackageInputSchema,
  ScaffoldResourceInputSchema,
  UpdateInputSchema,
  GenerateInputSchema,
  CLIInputSchema,
  ProjectConfigSchema,
  BetterTStackConfigSchema,
  InitResultSchema,
  ShadcnBaseSchema,
  ShadcnConfigSchema,
  UserRoleSchema,
} from "./schemas";

// Inferred types from Zod schemas
export type Database = z.infer<typeof DatabaseSchema>;
export type ORM = z.infer<typeof ORMSchema>;
export type Backend = z.infer<typeof BackendSchema>;
export type Runtime = z.infer<typeof RuntimeSchema>;
export type ServerCompute = z.infer<typeof ServerComputeSchema>;
export type Frontend = z.infer<typeof FrontendSchema>;
export type Addons = z.infer<typeof AddonsSchema>;
export type PackageManager = z.infer<typeof PackageManagerSchema>;
export type DatabaseSetup = z.infer<typeof DatabaseSetupSchema>;
export type API = z.infer<typeof APISchema>;
export type Auth = z.infer<typeof AuthSchema>;
export type Payments = z.infer<typeof PaymentsSchema>;
export type EmailRenderer = z.infer<typeof EmailRendererSchema>;
export type EmailDeploy = z.infer<typeof EmailDeploySchema>;
export type I18n = z.infer<typeof I18nSchema>;
export type I18nOptions = z.infer<typeof I18nOptionsSchema>;
export type WebDeploy = z.infer<typeof WebDeploySchema>;
export type ServerDeploy = z.infer<typeof ServerDeploySchema>;
export type DirectoryConflict = z.infer<typeof DirectoryConflictSchema>;
export type Template = z.infer<typeof TemplateSchema>;
export type AddonOptions = z.infer<typeof AddonOptionsSchema>;
export type DbSetupOptions = z.infer<typeof DbSetupOptionsSchema>;
export type ProjectName = z.infer<typeof ProjectNameSchema>;
export type ShadcnBase = z.infer<typeof ShadcnBaseSchema>;
export type ShadcnConfig = z.infer<typeof ShadcnConfigSchema>;
export type UserRole = z.infer<typeof UserRoleSchema>;

export type CreateInput = z.infer<typeof CreateInputSchema>;
export type AddInput = z.infer<typeof AddInputSchema>;
export type AppKind = z.infer<typeof AppKindSchema>;
export type ScaffoldAppInput = z.infer<typeof ScaffoldAppInputSchema>;
export type ScaffoldPackageInput = z.infer<typeof ScaffoldPackageInputSchema>;
export type ScaffoldResourceInput = z.infer<typeof ScaffoldResourceInputSchema>;
export type UpdateInput = z.infer<typeof UpdateInputSchema>;
export type GenerateInput = z.infer<typeof GenerateInputSchema>;
export type CLIInput = z.infer<typeof CLIInputSchema>;
export type ProjectConfig = z.infer<typeof ProjectConfigSchema>;
export type BetterTStackConfig = z.infer<typeof BetterTStackConfigSchema>;
export type InitResult = z.infer<typeof InitResultSchema>;

export type WebFrontend = Extract<
  Frontend,
  | "tanstack-router"
  | "react-router"
  | "tanstack-start"
  | "next"
  | "nuxt"
  | "svelte"
  | "solid"
  | "astro"
  | "none"
>;

export type DesktopWebFrontend = Exclude<WebFrontend, "none" | "solid">;

export type NativeFrontend = Extract<
  Frontend,
  "native-bare" | "native-uniwind" | "native-unistyles" | "none"
>;
