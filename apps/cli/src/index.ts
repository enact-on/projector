import { getAllJsonSchemas } from "@better-t-stack/types/json-schema";
import { os } from "@orpc/server";
import { Result } from "better-result";
import { createCli, type TrpcCli, type TrpcCliMeta } from "trpc-cli";
import z from "zod";

import { historyHandler } from "./commands/history";
import { openBuilderCommand, openDocsCommand, showSponsorsCommand } from "./commands/meta";
import { validateAccessSettings, withUserRolesAddon } from "./helpers/core/access-config";
import { addHandler, type AddResult } from "./helpers/core/add-handler";
import { createProjectHandler, createProjectHandlerResult } from "./helpers/core/command-handlers";
import {
  generateAppHandler,
  generatePackageHandler,
  type GenerateAppResult,
  type GeneratePackageResult,
} from "./helpers/core/generate-handler";
import {
  generateResourceHandler,
  type GenerateResourceResult,
} from "./helpers/core/generate-resource-handler";
import { updateHandler, type UpdateResult } from "./helpers/core/update-handler";
import { promptGenerateSelection, promptPackageName, promptResource } from "./prompts/generate";
import {
  type AddInput,
  type Addons,
  AddonsSchema,
  AppSpecSchema,
  type AddonOptions,
  type DbSetupOptions,
  DbSetupOptionsSchema,
  AddInputSchema,
  type API,
  APISchema,
  type Auth,
  AuthSchema,
  type Backend,
  BackendSchema,
  type BetterTStackConfig,
  type CreateInput,
  CreateInputSchema,
  type Database,
  DatabaseSchema,
  type DatabaseSetup,
  DatabaseSetupSchema,
  type DirectoryConflict,
  DirectoryConflictSchema,
  type EmailDeploy,
  EmailDeploySchema,
  type EmailRenderer,
  EmailRendererSchema,
  type Frontend,
  FrontendSchema,
  type GenerateInput,
  GenerateInputSchema,
  I18nRoutingStrategySchema,
  I18nOptionsSchema,
  I18nSchema,
  type InitResult,
  type ORM,
  ORMSchema,
  type PackageManager,
  PackageManagerSchema,
  type Payments,
  PaymentsSchema,
  type ProjectConfig,
  ProjectConfigSchema,
  ProjectNameSchema,
  type Runtime,
  RuntimeSchema,
  type ServerDeploy,
  ServerDeploySchema,
  ShadcnBaseSchema,
  type ScaffoldAppInput,
  ScaffoldAppInputSchema,
  ScaffoldAppInputPartialSchema,
  type ScaffoldPackageInput,
  type ScaffoldResourceInput,
  ScaffoldPackageInputSchema,
  ScaffoldResourceInputSchema,
  type UpdateInput,
  UpdateInputSchema,
  type Template,
  TemplateSchema,
  RlsSchema,
  SeparateSessionsSchema,
  UserRolesSchema,
  type WebDeploy,
  WebDeploySchema,
  WorkspacePackageNameSchema,
} from "./types";
import { getProcessMode, isSilent } from "./utils/context";
import {
  CLIError,
  DirectoryConflictError,
  MissingChoicesError,
  ProjectCreationError,
  UserCancelledError,
  displayError,
} from "./utils/errors";
import { getLatestCLIVersion } from "./utils/get-latest-cli-version";
import { normalizeResolvedI18n, resolveI18nCliFlags, type I18nCliInput } from "./utils/i18n-cli";
import { type ProjectLauncher, ProjectLauncherSchema } from "./utils/project-launcher";
import { validateResolvedConfigCompatibility } from "./validation";

export const SchemaNameSchema = z
  .enum([
    "all",
    "cli",
    "database",
    "orm",
    "backend",
    "runtime",
    "frontend",
    "addons",
    "packageManager",
    "databaseSetup",
    "api",
    "auth",
    "payments",
    "emailRenderer",
    "emailDeploy",
    "i18n",
    "i18nOptions",
    "webDeploy",
    "serverDeploy",
    "directoryConflict",
    "template",
    "addonOptions",
    "dbSetupOptions",
    "shadcnConfig",
    "createInput",
    "addInput",
    "scaffoldAppInput",
    "scaffoldPackageInput",
    "scaffoldResourceInput",
    "generateInput",
    "updateInput",
    "projectConfig",
    "betterTStackConfig",
    "betterTStackConfigFile",
    "initResult",
  ])
  .default("all");

const CreateVirtualInputSchema = ProjectConfigSchema.omit({
  projectDir: true,
  relativePath: true,
})
  .partial()
  .strict();

export type SchemaName = z.infer<typeof SchemaNameSchema>;

const command = os.$meta<TrpcCliMeta>({});

const ScaffoldPackageCommandInputSchema = ScaffoldPackageInputSchema.partial();

const ScaffoldResourceCommandInputSchema = ScaffoldResourceInputSchema.partial();

type ScaffoldResourceCommandInput = z.infer<typeof ScaffoldResourceCommandInputSchema>;
type ScaffoldPackageCommandInput = z.infer<typeof ScaffoldPackageCommandInputSchema>;
type ScaffoldAppCommandInput = z.infer<typeof ScaffoldAppInputPartialSchema>;

function parseAppInput(input: ScaffoldAppCommandInput): ScaffoldAppInput {
  const parsed = ScaffoldAppInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new CLIError({
      message: formatInputValidationError("generate app", parsed.error),
      cause: parsed.error,
    });
  }
  return parsed.data;
}

function hasCompleteAppSelection(input: ScaffoldAppCommandInput): boolean {
  if (input.kind === undefined || input.name === undefined) return false;
  if (input.kind === "backend") return input.backend !== undefined;
  return input.frontend !== undefined;
}

/** Without a terminal nobody can answer the generate prompts: exit 2 naming their flags. */
function exitIfNoTerminal(flags: string[]): void {
  if (process.stdin.isTTY === true || flags.length === 0) return;
  displayError(new MissingChoicesError({ flags, dependent: false }));
  process.exit(2);
}

function missingAppFlags(input: ScaffoldAppCommandInput): string[] {
  const flags: string[] = [];
  if (input.kind === undefined) flags.push("--kind");
  if (input.name === undefined) flags.push("--name");
  if (input.frontend === undefined && input.backend === undefined) {
    if (input.kind === undefined) {
      flags.push("--frontend (frontend and mobile apps) or --backend (backend apps)");
    } else {
      flags.push(input.kind === "backend" ? "--backend" : "--frontend");
    }
  }
  return flags;
}

async function resolveAppInput(input: ScaffoldAppCommandInput): Promise<ScaffoldAppInput> {
  if (hasCompleteAppSelection(input)) {
    return parseAppInput(input);
  }

  if (isSilent()) {
    throw new CLIError({
      message:
        'Silent mode requires "kind", "name", and the matching framework ("frontend" for frontend/mobile apps, "backend" for backend apps).',
    });
  }

  exitIfNoTerminal(missingAppFlags(input));

  const picked = await promptGenerateSelection();
  return parseAppInput({ ...picked, ...input });
}

async function resolvePackageName(input: ScaffoldPackageCommandInput): Promise<string> {
  if (input.name !== undefined) return input.name;
  if (isSilent()) {
    throw new CLIError({ message: 'Silent mode requires "name" to generate a package.' });
  }
  exitIfNoTerminal(["--name"]);
  return promptPackageName();
}

async function resolvePackageInput(
  input: ScaffoldPackageCommandInput,
): Promise<ScaffoldPackageInput> {
  const name = await resolvePackageName(input);

  const parsed = ScaffoldPackageInputSchema.safeParse({ ...input, name });
  if (!parsed.success) {
    throw new CLIError({
      message: formatInputValidationError("generate package", parsed.error),
      cause: parsed.error,
    });
  }
  return parsed.data;
}

async function resolveResourceInput(
  input: ScaffoldResourceCommandInput,
): Promise<ScaffoldResourceInput> {
  if (input.name === undefined && !isSilent()) exitIfNoTerminal(["--name"]);
  const asked = input.name === undefined && !isSilent() ? await promptResource(input.fields) : {};
  const parsed = ScaffoldResourceInputSchema.safeParse({ ...input, ...asked });
  if (!parsed.success) {
    throw new CLIError({
      message: formatInputValidationError("generate resource", parsed.error),
      cause: parsed.error,
    });
  }
  return parsed.data;
}

async function runGeneratePackageCommand(input: ScaffoldPackageCommandInput): Promise<void> {
  const resolved = await resolvePackageInput(input);
  await generatePackageHandler(resolved);
}

async function runGenerateAppCommand(input: ScaffoldAppCommandInput): Promise<void> {
  const resolved = await resolveAppInput(input);
  await generateAppHandler(resolved);
}

function unwrapGenerateResult(
  result: GeneratePackageResult | GenerateAppResult | GenerateResourceResult | undefined,
): GeneratePackageResult | GenerateAppResult | GenerateResourceResult {
  if (!result) {
    throw new UserCancelledError({ message: "Operation cancelled" });
  }
  if (!result.success) {
    throw new CLIError({
      message: result.error || "Unknown error occurred",
    });
  }
  return result;
}

const generate = os.router({
  package: command
    .meta({
      description: "Generate a new workspace package in an existing Better-T-Stack monorepo",
      negateBooleans: true,
    })
    .input(ScaffoldPackageCommandInputSchema)
    .handler(async ({ input }) => {
      await runGeneratePackageCommand(input);
    }),
  app: command
    .meta({
      description: "Generate a new app in an existing Better-T-Stack monorepo",
      negateBooleans: true,
    })
    .input(ScaffoldAppInputPartialSchema)
    .handler(async ({ input }) => {
      await runGenerateAppCommand(input);
    }),
  resource: command
    .meta({
      description:
        "Generate a resource in an existing project: table, API, permissions, screens and tests",
      negateBooleans: true,
      examples: [
        "generate resource --name invoice --fields title:string amount:decimal dueDate:date:optional status:draft/sent/paid",
      ],
    })
    .input(ScaffoldResourceCommandInputSchema)
    .handler(async ({ input }) => {
      await generateResourceHandler(await resolveResourceInput(input));
    }),
});

function getCliSchemaJson(): unknown {
  return createCli({
    router,
    name: "create-better-t-stack",
    version: getLatestCLIVersion(),
  }).toJSON();
}

export function getSchemaResult(name: SchemaName) {
  const schemas = getAllJsonSchemas();
  if (name === "all") {
    return {
      cli: getCliSchemaJson(),
      schemas,
    };
  }
  if (name === "cli") {
    return getCliSchemaJson();
  }
  return schemas[name];
}

export const router = os.router({
  create: command
    .meta({
      description: "Create a new Better-T-Stack project",
      default: true,
      negateBooleans: true,
    })
    .input(
      z.tuple([
        ProjectNameSchema.optional(),
        z.object({
          template: TemplateSchema.optional().describe("Use a predefined template"),
          yes: z.boolean().optional().default(false).describe("Use default configuration"),
          yolo: z
            .boolean()
            .optional()
            .default(false)
            .describe("(WARNING - NOT RECOMMENDED) Bypass validations and compatibility checks"),
          dryRun: z
            .boolean()
            .optional()
            .default(false)
            .describe("Validate setup without writing files"),
          verbose: z
            .boolean()
            .optional()
            .default(false)
            .describe("Show detailed result information"),
          database: DatabaseSchema.optional(),
          orm: ORMSchema.optional(),
          auth: AuthSchema.optional(),
          payments: PaymentsSchema.optional(),
          emailRenderer: EmailRendererSchema.optional(),
          emailDeploy: EmailDeploySchema.optional(),
          i18n: I18nSchema.optional(),
          i18nOptions: I18nOptionsSchema.optional(),
          i18nLocales: z
            .string()
            .optional()
            .describe("Comma-separated locales; the first entry is the source locale"),
          i18nSourceLocale: z.string().optional().describe("Canonical BCP-47 source locale"),
          i18nRouting: I18nRoutingStrategySchema.optional(),
          i18nDomain: z
            .array(z.string())
            .optional()
            .describe("Locale to host mapping, repeatable (fr=fr.example.com)"),
          i18nSkill: z.boolean().optional().describe("Generate the i18n-translate agent skill"),
          frontend: z.array(FrontendSchema).optional(),
          addons: z.array(AddonsSchema).optional(),
          git: z.boolean().optional(),
          packageManager: PackageManagerSchema.optional(),
          install: z.boolean().optional(),
          portless: z.boolean().optional(),
          userRoles: UserRolesSchema.optional().describe(
            `User types (Better Auth admin plugin roles), in place of the prompt, one JSON object each: '{"name":"admin"}' '{"name":"user"}' '{"name":"vendor","profileTable":true,"apps":["web"]}'`,
          ),
          rls: RlsSchema.optional(),
          separateSessions: SeparateSessionsSchema.optional(),
          open: ProjectLauncherSchema.optional(),
          dbSetup: DatabaseSetupSchema.optional(),
          backend: BackendSchema.optional(),
          runtime: RuntimeSchema.optional(),
          api: APISchema.optional(),
          webDeploy: WebDeploySchema.optional(),
          serverDeploy: ServerDeploySchema.optional(),
          directoryConflict: DirectoryConflictSchema.optional(),
          renderTitle: z.boolean().optional(),
          disableAnalytics: z.boolean().optional().default(false).describe("Disable analytics"),
          manualDb: z
            .boolean()
            .optional()
            .default(false)
            .describe("Skip automatic/manual database setup prompt and use manual setup"),
          dbSetupOptions: DbSetupOptionsSchema.optional().describe(
            "Structured database setup options",
          ),
          apps: z
            .array(AppSpecSchema)
            .optional()
            .describe(
              `The project's apps, in place of --frontend/--backend/--runtime: [{"kind":"frontend","frontend":"next"},{"kind":"backend","backend":"hono"},{"kind":"backend","name":"worker","backend":"fastify"}]`,
            ),
          shadcnPreset: z
            .string()
            .min(2)
            .optional()
            .describe("shadcn theme preset code, named preset, or preset URL"),
          shadcnBase: ShadcnBaseSchema.optional().describe("shadcn component base registry"),
          shadcnRtl: z.boolean().optional().describe("Enable right-to-left shadcn styles"),
          shadcnPointer: z.boolean().optional().describe("Enable shadcn pointer cursor styles"),
        }),
      ]),
    )
    .handler(async ({ input }) => {
      const [projectName, options] = input;
      const combinedInput = {
        projectName,
        ...options,
      };
      const result = await createProjectHandler(combinedInput);

      if (options.verbose) {
        return result;
      }
    }),
  createJson: command
    .meta({
      description: "Create a project from a raw JSON payload (agent-friendly)",
      jsonInput: "always",
    })
    .input(CreateInputSchema)
    .handler(async ({ input }) => {
      const result = await createProjectHandler(input, { silent: true, mode: "json" });
      if (!result) {
        throw new UserCancelledError({ message: "Operation cancelled" });
      }
      if (!result.success) {
        throw new CLIError({
          message: result.error || "Unknown error occurred",
        });
      }
      return result;
    }),
  generate,
  generateJson: command
    .meta({
      description: "Generate a package, app or resource from a raw JSON payload (agent-friendly)",
      jsonInput: "always",
    })
    .input(GenerateInputSchema)
    .handler(async ({ input }) => {
      switch (input.target) {
        case "package":
          return unwrapGenerateResult(
            await generatePackageHandler(input, { silent: true, mode: "json" }),
          );
        case "app":
          return unwrapGenerateResult(
            await generateAppHandler(input, { silent: true, mode: "json" }),
          );
        case "resource":
          return unwrapGenerateResult(
            await generateResourceHandler(input, { silent: true, mode: "json" }),
          );
      }
    }),
  schema: command
    .meta({ description: "Show runtime CLI and input schemas as JSON" })
    .input(
      z.object({
        name: SchemaNameSchema.describe("Schema name to inspect"),
      }),
    )
    .handler(({ input }) => getSchemaResult(input.name)),
  sponsors: command
    .meta({ description: "Show Better-T-Stack sponsors" })
    .handler(() => showSponsorsCommand()),
  docs: command
    .meta({ description: "Open Better-T-Stack documentation" })
    .handler(() => openDocsCommand()),
  builder: command
    .meta({ description: "Open the web-based stack builder" })
    .handler(() => openBuilderCommand()),
  add: command
    .meta({
      description: "Add addons or a workspace package to an existing Better-T-Stack project",
    })
    .input(
      z.object({
        addons: z.array(AddonsSchema).optional().describe("Addons to add"),
        package: WorkspacePackageNameSchema.optional(),
        envValidation: z.boolean().optional().describe("Set up env var validation with varlock"),
        i18n: I18nSchema.optional().describe("Add or adopt an i18n library"),
        i18nOptions: I18nOptionsSchema.optional(),
        i18nLocales: z
          .string()
          .optional()
          .describe("Comma-separated locales to add; the first entry is the source locale"),
        i18nSourceLocale: z.string().optional().describe("Canonical BCP-47 source locale"),
        i18nRouting: I18nRoutingStrategySchema.optional(),
        i18nDomain: z
          .array(z.string())
          .optional()
          .describe("Locale to host mapping, repeatable (fr=fr.example.com)"),
        i18nSkill: z.boolean().optional().describe("Generate the i18n-translate agent skill"),
        install: z
          .boolean()
          .optional()
          .default(false)
          .describe("Install dependencies after adding"),
        packageManager: PackageManagerSchema.optional().describe("Package manager to use"),
        projectDir: z.string().optional().describe("Project directory (defaults to current)"),
        dryRun: z
          .boolean()
          .optional()
          .default(false)
          .describe("Preview addon changes without writing files"),
        disableAnalytics: z.boolean().optional().default(false).describe("Disable analytics"),
      }),
    )
    .handler(async ({ input }) => {
      const folded = resolveI18nCliFlags({
        i18n: input.i18n,
        i18nOptions: input.i18nOptions,
        i18nLocales: input.i18nLocales,
        i18nSourceLocale: input.i18nSourceLocale,
        i18nRouting: input.i18nRouting,
        i18nDomain: input.i18nDomain,
        i18nSkill: input.i18nSkill,
      } as I18nCliInput);
      if (folded.isErr()) {
        throw folded.error;
      }

      const {
        i18nLocales: _i18nLocales,
        i18nSourceLocale: _i18nSourceLocale,
        i18nRouting: _i18nRouting,
        i18nDomain: _i18nDomain,
        i18nSkill: _i18nSkill,
        ...rest
      } = input;

      // The raw `--i18n-*` flags ride along so the Add Path can tell which
      // fields the caller set explicitly when it unions add-locales requests.
      await addHandler({
        ...rest,
        i18n: folded.value.i18n,
        i18nOptions: folded.value.i18nOptions,
        i18nLocales: input.i18nLocales,
        i18nSourceLocale: input.i18nSourceLocale,
        i18nRouting: input.i18nRouting,
        i18nDomain: input.i18nDomain,
        i18nSkill: input.i18nSkill,
      });
    }),
  addJson: command
    .meta({
      description: "Add addons or a workspace package from a raw JSON payload (agent-friendly)",
      jsonInput: "always",
    })
    .input(AddInputSchema)
    .handler(async ({ input }) => {
      const result = await addHandler(input, { silent: true, mode: "json" });
      if (!result) {
        throw new UserCancelledError({ message: "Operation cancelled" });
      }
      if (!result.success) {
        throw new CLIError({
          message: result.error || "Unknown error occurred",
        });
      }
      return result;
    }),
  update: command
    .meta({
      description:
        "Update a project to the current templates, merging them with your changes through git",
    })
    .input(UpdateInputSchema)
    .handler(async ({ input }) => {
      await updateHandler(input);
    }),
  updateJson: command
    .meta({
      description: "Update a project from a raw JSON payload (agent-friendly)",
      jsonInput: "always",
    })
    .input(UpdateInputSchema)
    .handler(async ({ input }) => {
      const result = await updateHandler(input, { silent: true, mode: "json" });
      if (!result?.success) throw new CLIError({ message: result?.error ?? "Update failed" });
      return result;
    }),
  history: command
    .meta({ description: "Show project creation history" })
    .input(
      z.object({
        limit: z.number().optional().default(10).describe("Number of entries to show"),
        clear: z.boolean().optional().default(false).describe("Clear all history"),
        json: z.boolean().optional().default(false).describe("Output as JSON"),
      }),
    )
    .handler(async ({ input }) => {
      await historyHandler(input);
    }),
});

export function createBtsCli(): TrpcCli {
  return createCli({
    router,
    name: "create-better-t-stack",
    version: getLatestCLIVersion(),
  });
}

// Re-export Result type from better-result for programmatic API consumers
export { Result } from "better-result";

/**
 * Error types that can be returned from create/createVirtual
 */
export type CreateError =
  | UserCancelledError
  | CLIError
  | DirectoryConflictError
  | ProjectCreationError;

function formatInputValidationError(label: string, error: z.ZodError): string {
  const details = error.issues
    .map((issue) => {
      const field = issue.path.join(".");
      return field ? `${field}: ${issue.message}` : issue.message;
    })
    .join("; ");

  return `Invalid ${label} input: ${details}`;
}

/**
 * Programmatic API to create a new Better-T-Stack project.
 * Returns a Result type - no console output, no interactive prompts.
 *
 * @example
 * ```typescript
 * import { create, Result } from "create-better-t-stack";
 *
 * const result = await create("my-app", {
 *   frontend: ["tanstack-router"],
 *   backend: "hono",
 *   runtime: "bun",
 *   database: "sqlite",
 *   orm: "drizzle",
 * });
 *
 * result.match({
 *   ok: (data) => console.log(`Project created at: ${data.projectDirectory}`),
 *   err: (error) => console.error(`Failed: ${error.message}`),
 * });
 *
 * // Or use unwrapOr for a default value
 * const data = result.unwrapOr(null);
 * ```
 */
export async function create(
  projectName?: string,
  options?: Partial<CreateInput>,
): Promise<Result<InitResult, CreateError>> {
  const rawInput = { ...options, projectName };
  const parsedInput = CreateInputSchema.safeParse(rawInput);

  if (!parsedInput.success) {
    return Result.err(
      new CLIError({
        message: formatInputValidationError("create", parsedInput.error),
        cause: parsedInput.error,
      }),
    );
  }

  const input = {
    ...parsedInput.data,
    renderTitle: false,
    verbose: true,
    disableAnalytics: parsedInput.data.disableAnalytics ?? true,
    directoryConflict: parsedInput.data.directoryConflict ?? "error",
  } as CreateInput & { projectName?: string };

  return Result.tryPromise({
    try: async () => {
      const result = await createProjectHandlerResult(input, {
        silent: true,
        mode: getProcessMode() ?? "api",
      });
      if (result.isErr()) {
        throw result.error;
      }
      return result.value as InitResult;
    },
    catch: (cause: unknown) => {
      if (UserCancelledError.is(cause)) return cause;
      if (CLIError.is(cause)) return cause;
      if (DirectoryConflictError.is(cause)) return cause;
      if (ProjectCreationError.is(cause)) return cause;
      return new CLIError({
        message: cause instanceof Error ? cause.message : String(cause),
        cause: cause,
      });
    },
  });
}

export async function sponsors() {
  return showSponsorsCommand();
}

export async function docs() {
  return openDocsCommand();
}

export async function builder() {
  return openBuilderCommand();
}

// Re-export virtual filesystem types for programmatic usage
export {
  VirtualFileSystem,
  type VirtualFileTree,
  type VirtualFile,
  type VirtualDirectory,
  type VirtualNode,
  type GeneratorOptions,
  GeneratorError,
  generate,
  EMBEDDED_TEMPLATES,
  TEMPLATE_COUNT,
} from "@better-t-stack/template-generator";

// Import for createVirtual
import {
  generate as generateProject,
  GeneratorError,
  type VirtualFileTree,
  EMBEDDED_TEMPLATES,
} from "@better-t-stack/template-generator";

/**
 * Programmatic API to generate a project in-memory (virtual filesystem).
 * Returns a Result with a VirtualFileTree without writing to disk.
 * Useful for web previews and testing.
 *
 * @example
 * ```typescript
 * import { createVirtual, EMBEDDED_TEMPLATES, Result } from "create-better-t-stack";
 *
 * const result = await createVirtual({
 *   frontend: ["tanstack-router"],
 *   backend: "hono",
 *   runtime: "bun",
 *   database: "sqlite",
 *   orm: "drizzle",
 * });
 *
 * result.match({
 *   ok: (tree) => console.log(`Generated ${tree.fileCount} files`),
 *   err: (error) => console.error(`Failed: ${error.message}`),
 * });
 * ```
 */
export async function createVirtual(
  options: Partial<Omit<ProjectConfig, "projectDir" | "relativePath">>,
): Promise<Result<VirtualFileTree, GeneratorError>> {
  const parsedInput = CreateVirtualInputSchema.safeParse(options);
  if (!parsedInput.success) {
    return Result.err(
      new GeneratorError({
        message: formatInputValidationError("virtual create", parsedInput.error),
        phase: "validation",
        cause: parsedInput.error,
      }),
    );
  }

  const virtualOptions = parsedInput.data;
  const config: ProjectConfig = {
    projectName: virtualOptions.projectName || "my-project",
    projectDir: "/virtual",
    relativePath: "./virtual",
    addonOptions: virtualOptions.addonOptions,
    dbSetupOptions: virtualOptions.dbSetupOptions,
    shadcn: virtualOptions.shadcn,
    database: virtualOptions.database || "none",
    orm: virtualOptions.orm || "none",
    backend: virtualOptions.backend || "hono",
    runtime: virtualOptions.runtime || (virtualOptions.serverDeploy === "vercel" ? "node" : "bun"),
    frontend: virtualOptions.frontend || ["tanstack-router"],
    addons: virtualOptions.addons || [],
    auth: virtualOptions.auth || "none",
    payments: virtualOptions.payments || "none",
    emailRenderer: virtualOptions.emailRenderer || "none",
    emailDeploy: virtualOptions.emailDeploy || "none",
    i18n: virtualOptions.i18n || "none",
    i18nOptions: virtualOptions.i18nOptions,
    git: virtualOptions.git ?? false,
    packageManager: virtualOptions.packageManager || "bun",
    install: false,
    portless: virtualOptions.portless ?? false,
    dbSetup: virtualOptions.dbSetup || "none",
    api: virtualOptions.api || "trpc",
    webDeploy: virtualOptions.webDeploy || "none",
    serverDeploy: virtualOptions.serverDeploy || "none",
    extraApps: virtualOptions.extraApps,
    userRoles: virtualOptions.userRoles,
    rls: virtualOptions.rls,
    separateSessions: virtualOptions.separateSessions,
  };

  const resolvedI18nConfig = withUserRolesAddon(normalizeResolvedI18n(config));
  const validationResult = validateResolvedConfigCompatibility(resolvedI18nConfig);
  if (validationResult.isErr()) {
    return Result.err(
      new GeneratorError({
        message: validationResult.error.message,
        phase: "validation",
        cause: validationResult.error,
      }),
    );
  }
  const accessResult = validateAccessSettings(resolvedI18nConfig);
  if (accessResult.isErr()) {
    return Result.err(
      new GeneratorError({
        message: accessResult.error.message,
        phase: "validation",
        cause: accessResult.error,
      }),
    );
  }

  return generateProject({
    config: resolvedI18nConfig,
    templates: EMBEDDED_TEMPLATES,
  });
}

export type {
  CreateInput,
  InitResult,
  ProjectConfig,
  BetterTStackConfig,
  Database,
  ORM,
  Backend,
  Runtime,
  Frontend,
  Addons,
  AddonOptions,
  DbSetupOptions,
  PackageManager,
  DatabaseSetup,
  API,
  Auth,
  Payments,
  EmailRenderer,
  EmailDeploy,
  WebDeploy,
  ServerDeploy,
  Template,
  DirectoryConflict,
  ProjectLauncher,
};

export { ProjectLauncherSchema };

export type { AddResult };

export type AddOptions = Pick<
  AddInput,
  | "addons"
  | "addonOptions"
  | "package"
  | "envValidation"
  | "install"
  | "packageManager"
  | "projectDir"
  | "dryRun"
  | "disableAnalytics"
  | "i18n"
  | "i18nOptions"
>;

/**
 * Programmatic API to add addons or a workspace package to an existing Better-T-Stack project.
 *
 * @example
 * ```typescript
 * import { add } from "create-better-t-stack";
 *
 * const result = await add({
 *   addons: ["biome", "husky"],
 *   install: true,
 * });
 *
 * if (result.success) {
 *   console.log(`Added: ${result.addedAddons.join(", ")}`);
 * }
 * ```
 */
export async function add(options: AddOptions = {}): Promise<AddResult> {
  const parsedInput = AddInputSchema.safeParse(options);
  if (!parsedInput.success) {
    return {
      success: false,
      addedAddons: [],
      projectDir: "",
      error: formatInputValidationError("add", parsedInput.error),
    };
  }

  const result = await addHandler(parsedInput.data, {
    silent: true,
    mode: getProcessMode() ?? "api",
  });
  return (
    result ?? {
      success: false,
      addedAddons: [],
      projectDir: parsedInput.data.projectDir ?? "",
      error: "Operation cancelled",
    }
  );
}

// Re-export error types for consumers
export {
  UserCancelledError,
  CLIError,
  ProjectCreationError,
  ValidationError,
  CompatibilityError,
  DirectoryConflictError,
  DatabaseSetupError,
} from "./utils/errors";

export type {
  ScaffoldAppInput,
  ScaffoldPackageInput,
  GenerateInput,
  GeneratePackageResult,
  GenerateAppResult,
  GenerateResourceResult,
};

/**
 * Programmatic API to generate a workspace package in an existing Better-T-Stack project.
 * Returns a structured result - no console output, no interactive prompts.
 *
 * @example
 * ```typescript
 * import { generatePackage } from "create-better-t-stack";
 *
 * const result = await generatePackage({ projectDir: "./my-app", name: "shared" });
 *
 * if (result.success) {
 *   console.log(`Generated ${result.name} at ${result.projectDir}`);
 * }
 * ```
 */
export async function generatePackage(
  options: ScaffoldPackageInput,
): Promise<GeneratePackageResult> {
  const parsedInput = ScaffoldPackageInputSchema.safeParse(options);
  if (!parsedInput.success) {
    return {
      success: false,
      kind: "package",
      projectDir: options.projectDir ?? "",
      name: options.name,
      error: formatInputValidationError("generate package", parsedInput.error),
    };
  }

  const result = await generatePackageHandler(parsedInput.data, {
    silent: true,
    mode: getProcessMode() ?? "api",
  });
  return (
    result ?? {
      success: false,
      kind: "package",
      projectDir: parsedInput.data.projectDir ?? "",
      name: parsedInput.data.name,
      error: "Operation cancelled",
    }
  );
}

/**
 * Programmatic API to generate an app in an existing Better-T-Stack project.
 * Returns a structured result - no console output, no interactive prompts.
 *
 * @example
 * ```typescript
 * import { generateApp } from "create-better-t-stack";
 *
 * const result = await generateApp({
 *   projectDir: "./my-app",
 *   kind: "frontend",
 *   name: "admin",
 *   frontend: "next",
 * });
 *
 * if (result.success) {
 *   console.log(`Generated ${result.name} at ${result.projectDir}`);
 * }
 * ```
 */
export async function generateApp(options: ScaffoldAppInput): Promise<GenerateAppResult> {
  const parsedInput = ScaffoldAppInputSchema.safeParse(options);
  if (!parsedInput.success) {
    return {
      success: false,
      kind: "app",
      projectDir: options.projectDir ?? "",
      name: options.name,
      appKind: options.kind,
      error: formatInputValidationError("generate app", parsedInput.error),
    };
  }

  const result = await generateAppHandler(parsedInput.data, {
    silent: true,
    mode: getProcessMode() ?? "api",
  });
  return (
    result ?? {
      success: false,
      kind: "app",
      projectDir: parsedInput.data.projectDir ?? "",
      name: parsedInput.data.name,
      appKind: parsedInput.data.kind,
      error: "Operation cancelled",
    }
  );
}

/**
 * Programmatic API to generate a resource in an existing project: a table that belongs to an
 * organization, its queries, router, permissions, screens and tests.
 * Returns a structured result - no console output, no interactive prompts.
 *
 * @example
 * ```typescript
 * import { generateResource } from "create-better-t-stack";
 *
 * const result = await generateResource({
 *   projectDir: "./my-app",
 *   name: "invoice",
 *   fields: ["title:string", "amount:decimal", "status:draft/sent/paid"],
 * });
 * ```
 */
export async function generateResource(
  options: ScaffoldResourceInput,
): Promise<GenerateResourceResult> {
  const failed = (error: string): GenerateResourceResult => ({
    success: false,
    kind: "resource",
    projectDir: options.projectDir ?? "",
    name: options.name,
    error,
  });
  const parsed = ScaffoldResourceInputSchema.safeParse(options);
  if (!parsed.success) return failed(formatInputValidationError("generate resource", parsed.error));

  const result = await generateResourceHandler(parsed.data, {
    silent: true,
    mode: getProcessMode() ?? "api",
  });
  return result ?? failed("Operation cancelled");
}

/**
 * Programmatic API to update a project to the current templates. It merges them with the
 * project's own changes through git and leaves the merge uncommitted for review.
 *
 * @example
 * ```typescript
 * import { update } from "create-better-t-stack";
 *
 * const preview = await update({ projectDir: "./my-app", dryRun: true });
 * console.log(preview.changedFiles, preview.conflicts);
 * ```
 */
export async function update(options: UpdateInput = {}): Promise<UpdateResult> {
  const failed = (error: string): UpdateResult => ({
    success: false,
    projectDir: options.projectDir ?? "",
    error,
  });
  const parsed = UpdateInputSchema.safeParse(options);
  if (!parsed.success) return failed(formatInputValidationError("update", parsed.error));

  const result = await updateHandler(parsed.data, {
    silent: true,
    mode: getProcessMode() ?? "api",
  });
  return result ?? failed("Operation cancelled");
}
