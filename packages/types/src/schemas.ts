import { z } from "zod";

import {
  AI_CHAT_UI_ADDONS,
  CAPTCHA_ADDONS,
  TASK_RUNNER_ADDONS,
  OBSERVABILITY_ADDONS,
  ROOT_SERVICE_WORKER_ADDONS,
  ROOT_SERVICE_WORKER_CONFLICT_MESSAGE,
} from "./compatibility";
import { ALL_PAYMENT_IDS } from "./payment-providers";

export const DatabaseSchema = z
  .enum(["none", "sqlite", "postgres", "mysql", "mongodb"])
  .describe("Database type");

export const ORMSchema = z.enum(["drizzle", "prisma", "mongoose", "none"]).describe("ORM type");

export const BackendSchema = z
  .enum(["hono", "express", "fastify", "elysia", "nitro", "convex", "self", "none"])
  .describe("Backend framework");

export const RuntimeSchema = z
  .enum(["bun", "node", "workers", "lambda", "none"])
  .describe("Runtime environment");

export const ServerComputeSchema = z
  .enum(["fargate", "lambda", "ec2", "eks"])
  .describe("AWS server compute runtime");

export const FrontendSchema = z
  .enum([
    "tanstack-router",
    "react-router",
    "tanstack-start",
    "next",
    "nuxt",
    "native-bare",
    "native-uniwind",
    "native-unistyles",
    "svelte",
    "solid",
    "astro",
    "none",
  ])
  .describe("Frontend framework");

export const AddonsSchema = z
  .enum([
    "pwa",
    "tauri",
    "electrobun",
    "starlight",
    "biome",
    "lefthook",
    "husky",
    "mcp",
    "turborepo",
    "nx",
    "vite-plus",
    "vitest",
    "playwright",
    "stryker",
    "fumadocs",
    "ultracite",
    "oxlint",
    "eslint",
    "opentui",
    "wxt",
    "skills",
    "evlog",
    "axiom",
    "sentry",
    "posthog",
    "onesignal",
    "mastra",
    "assistant-ui",
    "copilotkit",
    "turnstile",
    "recaptcha",
    "auth-organization",
    "auth-admin",
    "auth-two-factor",
    "auth-passkey",
    "auth-magic-link",
    "auth-email-otp",
    "auth-social",
    "auth-emails",
    "cloudflare-durable-objects",
    "cloudflare-containers",
    "cloudflare-sandboxes",
    "cloudflare-r2",
    "cloudflare-kv",
    "cloudflare-queues",
    "cloudflare-workers-ai",
    "cloudflare-ai-search",
    "cloudflare-flagship",
    "cloudflare-pipelines",
    "cloudflare-stream",
    "cloudflare-realtime-kit",
    "aws-lambda-microvm",
    "aws-s3",
    "aws-bedrock",
    "aws-sns",
    "aws-sqs",
    "aws-kinesis",
    "aws-eventbridge",
    "aws-scheduler",
    "aws-cloudfront",
    "aws-elasticache",
    "fly-sprites",
    "fly-redis",
    "fly-tigris",
    "railway-redis",
    "railway-buckets",
    "railway-sandboxes",
    "neon-ai-gateway",
    "neon-buckets",
    "prisma-buckets",
    "varlock",
    "env-check",
    "commitlint",
    "strict-hooks",
    "boundaries",
    "dependency-cruiser",
    "knip",
    "anti-slop",
    "stylelint",
    "bundle-analyzer",
    "example-feature",
    "github-actions",
    "none",
  ])
  .describe("Additional addons");

const AddonsListSchema = z.array(AddonsSchema).superRefine((addons, ctx) => {
  const taskRunners = addons.filter((addon) => TASK_RUNNER_ADDONS.includes(addon));
  if (taskRunners.length > 1) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "`nx`, `turborepo`, and `vite-plus` cannot be used together",
    });
  }

  const observabilityAddons = addons.filter((addon) => OBSERVABILITY_ADDONS.includes(addon));
  if (observabilityAddons.length > 1) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "`evlog` and `axiom` cannot be used together because Axiom includes evlog",
    });
  }

  if (addons.includes("vitest") && addons.includes("vite-plus")) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message:
        "`vitest` and `vite-plus` cannot be used together because Vite+ bundles its own test runner (`vp test`)",
    });
  }

  if (ROOT_SERVICE_WORKER_ADDONS.every((addon) => addons.includes(addon))) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: ROOT_SERVICE_WORKER_CONFLICT_MESSAGE });
  }

  const chatUiAddons = addons.filter((addon) => AI_CHAT_UI_ADDONS.includes(addon));
  if (chatUiAddons.length > 1) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "`assistant-ui` and `copilotkit` cannot be used together; pick one chat UI",
    });
  }

  const captchaAddons = addons.filter((addon) => CAPTCHA_ADDONS.includes(addon));
  if (captchaAddons.length > 1) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "`turnstile` and `recaptcha` cannot be used together; choose one captcha provider",
    });
  }

  if (addons.includes("eslint") && addons.includes("vite-plus")) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message:
        "`eslint` and `vite-plus` cannot be used together because Vite+ already provides linting and formatting",
    });
  }
});

export const PackageManagerSchema = z.enum(["npm", "pnpm", "bun"]).describe("Package manager");

export const DatabaseSetupSchema = z
  .enum([
    "turso",
    "neon",
    "prisma-postgres",
    "planetscale",
    "mongodb-atlas",
    "supabase",
    "d1",
    "docker",
    "aurora",
    "fly",
    "railway",
    "none",
  ])
  .describe("Database hosting setup");

export const APISchema = z.enum(["trpc", "orpc", "none"]).describe("API type");

export const AuthSchema = z
  .enum(["better-auth", "clerk", "none"])
  .describe("Authentication provider");

export const PaymentsSchema = z.enum(ALL_PAYMENT_IDS).describe("Payments provider");

export const EmailRendererSchema = z.enum(["react-email", "none"]).describe("Email renderer");

export const EmailDeploySchema = z.enum(["cloudflare", "ses", "none"]).describe("Email deploy");

export const I18N_LIBRARY_VALUES = ["lingui", "paraglide", "i18next", "wuchale"] as const;

export const I18N_VALUES = [...I18N_LIBRARY_VALUES, "none"] as const;

export const I18nSchema = z.enum(I18N_VALUES).describe("Internationalization library");

export const I18nRoutingStrategySchema = z
  .enum(["cookie", "prefix", "domain"])
  .describe("Locale routing strategy");

export const I18nOptionsSchema = z
  .strictObject({
    sourceLocale: z
      .string()
      .default("en")
      .describe("Canonical BCP-47 source locale; must be included in locales"),
    locales: z
      .array(z.string())
      .default(["en", "es", "fr"])
      .describe("Configured locales; must include the source locale"),
    routing: z
      .strictObject({
        strategy: I18nRoutingStrategySchema.default("cookie"),
        prefixDefaultLocale: z.boolean().default(false).describe("Prefix the source locale too"),
        domains: z
          .record(z.string(), z.string())
          .optional()
          .describe("Locale to host mapping; only for the domain strategy"),
      })
      .optional()
      .describe("Locale routing configuration"),
    translateSkill: z.boolean().default(true).describe("Generate the i18n-translate agent skill"),
  })
  .describe("Internationalization options");

export const WebDeploySchema = z
  .enum(["cloudflare", "prisma", "aws", "docker", "vercel", "hetzner", "none"])
  .describe("Web deployment");

export const ServerDeploySchema = z
  .enum([
    "cloudflare",
    "prisma",
    "aws",
    "docker",
    "vercel",
    "hetzner",
    "fly",
    "railway",
    "neon",
    "none",
  ])
  .describe("Server deployment");

export const DirectoryConflictSchema = z
  .enum(["merge", "overwrite", "increment", "error"])
  .describe("How to handle existing directory conflicts");

export const TemplateSchema = z
  .enum(["mern", "pern", "t3", "uniwind", "none"])
  .describe("Predefined project template");

export const WxtTemplateSchema = z
  .enum(["vanilla", "vue", "react", "solid", "svelte"])
  .describe("WXT template");

export const TuiTemplateSchema = z.enum(["core", "react", "solid"]).describe("OpenTUI template");

export const FumadocsTemplateSchema = z
  .enum([
    "next-mdx",
    "next-mdx-static",
    "waku",
    "react-router",
    "react-router-spa",
    "tanstack-start",
    "tanstack-start-spa",
    "astro",
  ])
  .describe("Fumadocs template");

export const FumadocsSearchSchema = z
  .enum(["orama", "orama-cloud"])
  .describe("Fumadocs search solution");

export const FumadocsOgImageSchema = z
  .enum(["next-og", "takumi"])
  .describe("Fumadocs OG image generator");

export const FumadocsAiChatSchema = z
  .enum(["openrouter", "llmgateway", "inkeep"])
  .describe("Fumadocs AI chat provider");

export const InstallScopeSchema = z.enum(["project", "global"]).describe("Installation scope");

export const McpServerSchema = z
  .enum([
    "better-t-stack",
    "context7",
    "nx",
    "cloudflare-docs",
    "convex",
    "shadcn",
    "next-devtools",
    "nuxt-docs",
    "nuxt-ui-docs",
    "svelte-docs",
    "astro-docs",
    "planetscale",
    "neon",
    "supabase",
    "better-auth",
    "clerk",
    "expo",
    "polar",
  ])
  .describe("MCP server to install");

export const McpAgentSchema = z
  .enum([
    "antigravity",
    "cline",
    "cline-cli",
    "cursor",
    "claude-code",
    "codex",
    "opencode",
    "gemini-cli",
    "github-copilot-cli",
    "grok-build",
    "mcporter",
    "vscode",
    "windsurf",
    "zed",
    "claude-desktop",
    "goose",
    "fx",
    "kilo-code",
    "kimi-code",
    "kiro-cli",
  ])
  .describe("Agent target for MCP installation");

export const SkillsSourceSchema = z
  .enum([
    "vercel-labs/agent-skills",
    "vercel/ai",
    "vercel/turborepo",
    "honojs/skills",
    "vercel/next.js",
    "nuxt/ui",
    "heroui-inc/heroui",
    "shadcn/ui",
    "better-auth/skills",
    "clerk/skills",
    "neondatabase/agent-skills",
    "supabase/agent-skills",
    "planetscale/database-skills",
    "expo/skills",
    "prisma/skills",
    "elysiajs/skills",
    "get-convex/agent-skills",
    "msmps/opentui-skill",
    "haydenbleasel/ultracite",
    "https://www.evlog.dev",
  ])
  .describe("Skill source repository");

export const SkillsAgentSchema = z
  .enum([
    "universal",
    "adal",
    "aider-desk",
    "amp",
    "antigravity",
    "antigravity-cli",
    "astrbot",
    "augment",
    "autohand-code",
    "bob",
    "claude-code",
    "cline",
    "codearts-agent",
    "codebuddy",
    "codemaker",
    "codestudio",
    "codex",
    "command-code",
    "continue",
    "cortex",
    "crush",
    "cursor",
    "deepagents",
    "devin",
    "dexto",
    "droid",
    "eve",
    "firebender",
    "forgecode",
    "gemini-cli",
    "github-copilot",
    "goose",
    "grok",
    "hermes-agent",
    "iflow-cli",
    "inference-sh",
    "jazz",
    "junie",
    "kilo",
    "kimchi",
    "kimi-code-cli",
    "kiro-cli",
    "kode",
    "lingma",
    "loaf",
    "mcpjam",
    "minimax-code",
    "mistral-vibe",
    "moxby",
    "mux",
    "neovate",
    "ona",
    "clawdbot",
    "openclaw",
    "opencode",
    "openhands",
    "pi",
    "pochi",
    "posit-assistant",
    "promptscript",
    "qoder",
    "qoder-cn",
    "qwen-code",
    "reasonix",
    "replit",
    "roo",
    "rovodev",
    "tabnine-cli",
    "terramind",
    "tinycloud",
    "trae",
    "trae-cn",
    "warp",
    "windsurf",
    "zcode",
    "zed",
    "zencoder",
    "zenflow",
  ])
  .describe(
    "Agent target for skill installation; prefer universal for agents that consume .agents/skills",
  );

export const SkillSelectionSchema = z.strictObject({
  source: SkillsSourceSchema.describe("Skill source to install from"),
  skills: z.array(z.string()).describe("Curated skill names to install from this source"),
});

export const UltraciteLinterSchema = z.enum(["biome", "oxlint"]).describe("Ultracite linter");

export const UltraciteEditorSchema = z
  .enum([
    "vscode",
    "cursor",
    "windsurf",
    "devin",
    "codebuddy",
    "antigravity",
    "bob",
    "kiro",
    "trae",
    "void",
    "zed",
    "universal",
  ])
  .describe("Ultracite editor integration");

export const UltraciteAgentSchema = z
  .enum([
    "universal",
    "claude",
    "codex",
    "jules",
    "replit",
    "devin",
    "lovable",
    "zencoder",
    "ona",
    "openclaw",
    "continue",
    "snowflake-cortex",
    "deepagents",
    "qoder",
    "kimi-cli",
    "mcpjam",
    "mux",
    "pi",
    "adal",
    "copilot",
    "cline",
    "amp",
    "aider",
    "firebase-studio",
    "open-hands",
    "gemini",
    "junie",
    "augmentcode",
    "bob",
    "kilo-code",
    "goose",
    "roo-code",
    "warp",
    "droid",
    "opencode",
    "crush",
    "qwen",
    "amazon-q-cli",
    "firebender",
    "cursor-cli",
    "mistral-vibe",
    "vercel",
    "snowflake-coco",
    "kimi-code",
    "xum",
    "kiro-cli",
    "fx",
    "antigravity",
    "grok",
  ])
  .describe("Ultracite agent integration");

export const UltraciteHookSchema = z
  .enum([
    "cursor",
    "windsurf",
    "devin",
    "codebuddy",
    "claude",
    "codex",
    "deepagents",
    "copilot",
    "grok",
  ])
  .describe("Ultracite hook integration");

export const DbSetupModeSchema = z
  .enum(["manual", "auto", "alchemy"])
  .describe("Database setup mode");

export const NeonSetupMethodSchema = z
  .enum(["neon-new", "neon", "neondb", "neonctl"])
  .describe("Neon database provisioning method");

export const AddonOptionsSchema = z
  .strictObject({
    wxt: z
      .strictObject({
        template: WxtTemplateSchema,
        devPort: z.number().int().min(1).max(65535).optional().describe("WXT dev server port"),
      })
      .optional()
      .describe("Options for the WXT addon"),
    fumadocs: z
      .strictObject({
        template: FumadocsTemplateSchema,
        devPort: z.number().int().min(1).max(65535).optional().describe("Fumadocs dev server port"),
        search: FumadocsSearchSchema.optional().describe("Fumadocs search solution"),
        ogImage: FumadocsOgImageSchema.optional().describe("Fumadocs OG image generator"),
        aiChat: FumadocsAiChatSchema.optional().describe("Fumadocs AI chat provider"),
      })
      .optional()
      .describe("Options for the Fumadocs addon"),
    opentui: z
      .strictObject({
        template: TuiTemplateSchema,
      })
      .optional()
      .describe("Options for the OpenTUI addon"),
    mcp: z
      .strictObject({
        scope: InstallScopeSchema.optional(),
        servers: z.array(McpServerSchema).optional().describe("MCP servers to install"),
        agents: z.array(McpAgentSchema).optional().describe("Agents to wire MCP servers into"),
      })
      .optional()
      .describe("Options for the MCP addon"),
    skills: z
      .strictObject({
        scope: InstallScopeSchema.optional(),
        agents: z.array(SkillsAgentSchema).optional().describe("Agents to install skills into"),
        selections: z.array(SkillSelectionSchema).optional().describe("Skills grouped by source"),
      })
      .optional()
      .describe("Options for the Skills addon"),
    ultracite: z
      .strictObject({
        linter: UltraciteLinterSchema.optional(),
        editors: z.array(UltraciteEditorSchema).optional(),
        agents: z.array(UltraciteAgentSchema).optional(),
        hooks: z.array(UltraciteHookSchema).optional(),
      })
      .optional()
      .describe("Options for the Ultracite addon"),
  })
  .describe("Addon-specific configuration");

export const DbSetupOptionsSchema = z
  .strictObject({
    mode: DbSetupModeSchema.optional().describe("How database setup should be executed"),
    neon: z
      .strictObject({
        method: NeonSetupMethodSchema.optional(),
        projectName: z.string().min(1).optional().describe("Neon project name"),
        regionId: z.string().min(1).optional().describe("Neon region identifier"),
      })
      .optional()
      .describe("Options for Neon setup"),
    prismaPostgres: z
      .strictObject({
        regionId: z.string().min(1).optional().describe("Prisma Postgres region identifier"),
      })
      .optional()
      .describe("Options for Prisma Postgres setup"),
    turso: z
      .strictObject({
        databaseName: z.string().min(1).optional().describe("Turso database name"),
        groupName: z.string().min(1).optional().describe("Turso database group name"),
        installCli: z
          .boolean()
          .optional()
          .describe("Whether the CLI may install the Turso CLI automatically"),
      })
      .optional()
      .describe("Options for Turso setup"),
  })
  .describe("Database setup configuration");

export const ProjectNameSchema = z
  .string()
  .min(1, "Project name cannot be empty")
  .max(255, "Project name must be less than 255 characters")
  .refine(
    (name) => name === "." || !name.startsWith("."),
    "Project name cannot start with a dot (except for '.')",
  )
  .refine((name) => name === "." || !name.startsWith("-"), "Project name cannot start with a dash")
  .refine((name) => {
    const invalidChars = ["<", ">", ":", '"', "|", "?", "*"];
    return !invalidChars.some((char) => name.includes(char));
  }, "Project name contains invalid characters")
  .refine((name) => name.toLowerCase() !== "node_modules", "Project name is reserved")
  .describe("Project name or path");

export const SHADCN_BASE_VALUES = ["baseui", "radixui", "react-aria"] as const;

export const ShadcnBaseSchema = z.enum(SHADCN_BASE_VALUES).describe("shadcn component base");

export const SHADCN_BASE_TO_REGISTRY = {
  baseui: "base",
  radixui: "radix",
  "react-aria": "aria",
} as const;

export const ShadcnConfigSchema = z.strictObject({
  preset: z.string().min(2).optional(),
  base: ShadcnBaseSchema.optional(),
  rtl: z.boolean().optional(),
  pointer: z.boolean().optional(),
});

export const AppKindSchema = z
  .enum(["frontend", "backend", "mobile"])
  .describe("Kind of app to generate");

export const AppNameSchema = z
  .string()
  .min(1, "App name cannot be empty")
  .max(64, "App name must not exceed 64 characters")
  .regex(/^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/, "App name must be an unscoped lowercase npm name")
  .refine((name) => name !== "node_modules", "App name is reserved")
  .describe("Name of an app to scaffold");

export const UserRoleNameSchema = z
  .string()
  .min(1, "User type cannot be empty")
  .max(32, "User type must not exceed 32 characters")
  .regex(
    /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/,
    "User type must be lowercase snake_case, like `vendor` or `support_agent`",
  )
  .describe("Name of a user type (a Better Auth admin plugin role)");

export const UserRoleSchema = z
  .strictObject({
    name: UserRoleNameSchema,
    profileTable: z
      .boolean()
      .optional()
      .describe("Generate a `<name>_profile` table with one row per user (Drizzle only)"),
    apps: z
      .array(AppNameSchema)
      .optional()
      .describe(
        'Client apps this user type can sign in to ("web", "native" or an extra app name); every app when omitted. Admins can use every app.',
      ),
  })
  .describe("A type of user");

export const UserRolesSchema = z
  .array(UserRoleSchema)
  .describe(
    'User types, stored as Better Auth admin plugin roles. Must include "admin"; the first other type is given to new sign-ups.',
  );

export const SeparateSessionsSchema = z
  .boolean()
  .describe(
    "Each client app signs in through its own Better Auth instance, so a session from one app never opens another (Better Auth + Hono)",
  );

export const RlsSchema = z
  .boolean()
  .describe(
    "Postgres row-level security for organization data (Drizzle + Postgres + auth-organization)",
  );

const AppSpecNameSchema = AppNameSchema.optional().describe(
  "Folder name under apps/; required for every app after the first of its kind",
);

export const AppSpecSchema = z
  .discriminatedUnion("kind", [
    z.strictObject({
      kind: z.literal("frontend"),
      name: AppSpecNameSchema,
      frontend: FrontendSchema.describe("Web frontend framework"),
    }),
    z.strictObject({
      kind: z.literal("backend"),
      name: AppSpecNameSchema,
      backend: BackendSchema.describe(
        'Backend framework; "self" and "convex" only as the first backend',
      ),
      runtime: RuntimeSchema.optional().describe(
        "Runtime for this backend (defaults to the first backend's runtime, or bun)",
      ),
    }),
    z.strictObject({
      kind: z.literal("mobile"),
      name: AppSpecNameSchema,
      frontend: FrontendSchema.describe("Native frontend framework"),
    }),
  ])
  .describe("An app of the project");

export const ExtraAppSchema = z
  .discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("frontend"), name: AppNameSchema, frontend: FrontendSchema }),
    z.strictObject({
      kind: z.literal("backend"),
      name: AppNameSchema,
      backend: BackendSchema,
      runtime: RuntimeSchema.optional(),
    }),
    z.strictObject({ kind: z.literal("mobile"), name: AppNameSchema, frontend: FrontendSchema }),
  ])
  .describe("An app after the first of its kind, in apps/<name>");

export const CreateInputSchema = z
  .object({
    shadcn: ShadcnConfigSchema.optional(),
    projectName: z.string().optional(),
    template: TemplateSchema.optional(),
    yes: z.boolean().optional(),
    yolo: z.boolean().optional(),
    dryRun: z.boolean().optional(),
    verbose: z.boolean().optional(),
    addonOptions: AddonOptionsSchema.optional(),
    dbSetupOptions: DbSetupOptionsSchema.optional(),
    database: DatabaseSchema.optional(),
    orm: ORMSchema.optional(),
    auth: AuthSchema.optional(),
    payments: PaymentsSchema.optional(),
    emailRenderer: EmailRendererSchema.optional(),
    emailDeploy: EmailDeploySchema.optional(),
    i18n: I18nSchema.optional(),
    i18nOptions: I18nOptionsSchema.optional(),
    frontend: z.array(FrontendSchema).optional(),
    addons: AddonsListSchema.optional(),
    git: z.boolean().optional(),
    packageManager: PackageManagerSchema.optional(),
    install: z.boolean().optional(),
    dbSetup: DatabaseSetupSchema.optional(),
    backend: BackendSchema.optional(),
    runtime: RuntimeSchema.optional(),
    serverCompute: ServerComputeSchema.optional(),
    api: APISchema.optional(),
    webDeploy: WebDeploySchema.optional(),
    serverDeploy: ServerDeploySchema.optional(),
    directoryConflict: DirectoryConflictSchema.optional(),
    renderTitle: z.boolean().optional(),
    disableAnalytics: z.boolean().optional(),
    manualDb: z.boolean().optional(),
    portless: z.boolean().optional(),
    userRoles: UserRolesSchema.optional(),
    rls: RlsSchema.optional(),
    separateSessions: SeparateSessionsSchema.optional(),
    apps: z
      .array(AppSpecSchema)
      .optional()
      .describe("The project's apps, added one by one; replaces frontend, backend and runtime"),
  })
  .strict()
  .refine((input) => !(input.manualDb !== undefined && input.dbSetupOptions?.mode !== undefined), {
    message: "`manualDb` and `dbSetupOptions.mode` are mutually exclusive",
    path: ["dbSetupOptions", "mode"],
  })
  .refine(
    (input) =>
      input.apps === undefined ||
      (input.frontend === undefined && input.backend === undefined && input.runtime === undefined),
    {
      message: "`apps` replaces `frontend`, `backend` and `runtime`; pass one or the other",
      path: ["apps"],
    },
  );

export const WorkspacePackageNameSchema = z
  .string()
  .min(1, "Package name cannot be empty")
  .max(214, "Package name must not exceed 214 characters")
  .regex(
    /^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/,
    "Package name must be an unscoped lowercase npm name",
  )
  .refine((name) => name !== "node_modules", "Package name is reserved")
  .describe("Name of a workspace package to scaffold");

export const AddInputSchema = z
  .object({
    shadcn: ShadcnConfigSchema.optional(),
    addons: AddonsListSchema.optional(),
    package: WorkspacePackageNameSchema.optional(),
    envValidation: z.boolean().optional(),
    addonOptions: AddonOptionsSchema.optional(),
    i18n: I18nSchema.optional(),
    i18nOptions: I18nOptionsSchema.optional(),
    webDeploy: WebDeploySchema.optional(),
    serverDeploy: ServerDeploySchema.optional(),
    serverCompute: ServerComputeSchema.optional(),
    projectDir: z.string().optional(),
    install: z.boolean().optional(),
    packageManager: PackageManagerSchema.optional(),
    dryRun: z.boolean().optional(),
    disableAnalytics: z.boolean().optional(),
  })
  .strict();

export const ScaffoldPackageInputSchema = z
  .strictObject({
    name: WorkspacePackageNameSchema,
    envValidation: z.boolean().optional().describe("Set up env var validation with varlock"),
    projectDir: z.string().optional(),
    install: z.boolean().optional(),
    dryRun: z.boolean().optional(),
    packageManager: PackageManagerSchema.optional(),
    disableAnalytics: z.boolean().optional(),
  })
  .describe("Input for scaffolding a workspace package");

const NATIVE_FRONTENDS: ReadonlySet<z.infer<typeof FrontendSchema>> = new Set([
  "native-bare",
  "native-uniwind",
  "native-unistyles",
]);

const UNGENERATABLE_BACKENDS: ReadonlySet<z.infer<typeof BackendSchema>> = new Set([
  "none",
  "self",
  "convex",
]);

const ScaffoldAppInputBaseSchema = z.strictObject({
  kind: AppKindSchema,
  name: AppNameSchema,
  frontend: FrontendSchema.optional().describe("Frontend framework for the app"),
  backend: BackendSchema.optional().describe("Backend framework for the app"),
  runtime: RuntimeSchema.optional().describe(
    "Runtime for a backend app (defaults to the project's runtime, or bun)",
  ),
  projectDir: z.string().optional(),
  install: z.boolean().optional(),
  dryRun: z.boolean().optional(),
  packageManager: PackageManagerSchema.optional(),
  disableAnalytics: z.boolean().optional(),
});

export const ScaffoldAppInputSchema = ScaffoldAppInputBaseSchema.superRefine((input, ctx) => {
  const hasNativeFrontend = input.frontend !== undefined && NATIVE_FRONTENDS.has(input.frontend);
  const hasWebFrontend =
    input.frontend !== undefined && input.frontend !== "none" && !hasNativeFrontend;

  if (input.runtime !== undefined && input.kind !== "backend") {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["runtime"],
      message: `\`runtime\` is only allowed when \`kind\` is "backend"`,
    });
  }

  if (input.backend !== undefined && input.kind !== "backend") {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["backend"],
      message: `\`backend\` is not allowed when \`kind\` is "${input.kind}"`,
    });
  }

  if (input.kind === "frontend") {
    if (input.frontend === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["frontend"],
        message: '`frontend` is required when `kind` is "frontend"',
      });
    } else if (!hasWebFrontend) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["frontend"],
        message: '`frontend` must be a web frontend when `kind` is "frontend"',
      });
    }
    return;
  }

  if (input.kind === "backend") {
    if (input.backend === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["backend"],
        message: '`backend` is required when `kind` is "backend"',
      });
    } else if (UNGENERATABLE_BACKENDS.has(input.backend)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["backend"],
        message:
          '`backend` must be "hono", "express", "fastify", or "elysia" when `kind` is "backend"',
      });
    }
    return;
  }

  if (input.frontend === undefined) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["frontend"],
      message: '`frontend` is required when `kind` is "mobile"',
    });
  } else if (!hasNativeFrontend) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["frontend"],
      message: '`frontend` must be a native frontend when `kind` is "mobile"',
    });
  }
});

/**
 * Refinement-free partial of `ScaffoldAppInputSchema` for surfaces that collect
 * fields incrementally (CLI flags, interactive filling) and validate later.
 */
export const ScaffoldAppInputPartialSchema = ScaffoldAppInputBaseSchema.partial();

export const ScaffoldResourceInputSchema = z
  .strictObject({
    name: z
      .string()
      .trim()
      .min(1, "Resource name cannot be empty")
      .max(40, "Resource name must not exceed 40 characters")
      .describe("Singular name of the resource, such as invoice or line-item"),
    fields: z
      .array(z.string())
      .optional()
      .describe(
        "Fields as name:type, such as title:string amount:decimal dueDate:date:optional status:draft/sent/paid",
      ),
    plural: z.string().trim().min(1).max(45).optional().describe("Plural of an irregular noun"),
    app: z.string().optional().describe("Next.js app that gets the screens (default: web)"),
    projectDir: z.string().optional(),
    install: z.boolean().optional(),
    dryRun: z.boolean().optional(),
    packageManager: PackageManagerSchema.optional(),
    disableAnalytics: z.boolean().optional(),
  })
  .describe("Input for generating a resource: table, API, permissions, screens and tests");

export const GenerateInputSchema = z.discriminatedUnion("target", [
  ScaffoldPackageInputSchema.extend({ target: z.literal("package") }),
  ScaffoldAppInputSchema.extend({ target: z.literal("app") }),
  ScaffoldResourceInputSchema.extend({ target: z.literal("resource") }),
]);

export const UpdateInputSchema = z
  .strictObject({
    projectDir: z.string().optional(),
    base: z
      .string()
      .min(1)
      .optional()
      .describe("Commit that holds the project exactly as it was generated (default: found)"),
    dryRun: z.boolean().optional().describe("Show what would change without changing it"),
    disableAnalytics: z.boolean().optional(),
  })
  .describe("Input for updating a project to the current templates");

export const CLIInputSchema = CreateInputSchema.safeExtend({
  projectDirectory: z.string().optional(),
}).strict();

export const ProjectConfigSchema = z.object({
  shadcn: ShadcnConfigSchema.optional(),
  projectName: z.string(),
  projectDir: z.string(),
  relativePath: z.string(),
  addonOptions: AddonOptionsSchema.optional(),
  dbSetupOptions: DbSetupOptionsSchema.optional(),
  database: DatabaseSchema,
  orm: ORMSchema,
  backend: BackendSchema,
  runtime: RuntimeSchema,
  serverCompute: ServerComputeSchema.optional(),
  frontend: z.array(FrontendSchema),
  addons: AddonsListSchema,
  auth: AuthSchema,
  payments: PaymentsSchema,
  emailRenderer: EmailRendererSchema,
  emailDeploy: EmailDeploySchema,
  i18n: I18nSchema.default("none"),
  i18nOptions: I18nOptionsSchema.optional(),
  git: z.boolean(),
  packageManager: PackageManagerSchema,
  install: z.boolean(),
  dbSetup: DatabaseSetupSchema,
  api: APISchema,
  webDeploy: WebDeploySchema,
  serverDeploy: ServerDeploySchema,
  portless: z.boolean().optional(),
  userRoles: UserRolesSchema.optional(),
  rls: RlsSchema.optional(),
  separateSessions: SeparateSessionsSchema.optional(),
  extraApps: z
    .array(ExtraAppSchema)
    .optional()
    .describe("Apps after the first of each kind, in apps/<name>"),
});

export const BetterTStackConfigSchema = z.object({
  shadcn: ShadcnConfigSchema.optional(),
  version: z.string().describe("CLI version used to create this project"),
  createdAt: z.string().describe("Timestamp when the project was created"),
  reproducibleCommand: z.string().optional().describe("Command to reproduce this project setup"),
  addonOptions: AddonOptionsSchema.optional(),
  dbSetupOptions: DbSetupOptionsSchema.optional(),
  database: DatabaseSchema,
  orm: ORMSchema,
  backend: BackendSchema,
  runtime: RuntimeSchema,
  serverCompute: ServerComputeSchema.optional(),
  frontend: z.array(FrontendSchema),
  addons: AddonsListSchema,
  auth: AuthSchema,
  payments: PaymentsSchema,
  emailRenderer: EmailRendererSchema.optional(),
  emailDeploy: EmailDeploySchema.optional(),
  i18n: I18nSchema.optional(),
  i18nOptions: I18nOptionsSchema.optional(),
  packageManager: PackageManagerSchema,
  dbSetup: DatabaseSetupSchema,
  api: APISchema,
  webDeploy: WebDeploySchema,
  serverDeploy: ServerDeploySchema,
  portless: z.boolean().optional(),
  userRoles: UserRolesSchema.optional(),
  rls: RlsSchema.optional(),
  separateSessions: SeparateSessionsSchema.optional(),
  extraApps: z
    .array(ExtraAppSchema)
    .optional()
    .describe("Apps after the first of each kind, in apps/<name>"),
});

export const BetterTStackConfigFileSchema = BetterTStackConfigSchema.safeExtend({
  $schema: z.string().optional().describe("JSON Schema reference for validation"),
})
  .strict()
  .meta({
    id: "https://r2.better-t-stack.dev/schema.json",
    title: "Better-T-Stack Configuration",
    description: "Configuration file for Better-T-Stack projects",
  });

export const InitResultSchema = z.object({
  success: z.boolean(),
  projectConfig: ProjectConfigSchema,
  reproducibleCommand: z.string(),
  timeScaffolded: z.string(),
  elapsedTimeMs: z.number(),
  projectDirectory: z.string(),
  relativePath: z.string(),
  error: z.string().optional(),
  warnings: z.array(z.string()).optional(),
});

export const DATABASE_VALUES = DatabaseSchema.options;
export const ORM_VALUES = ORMSchema.options;
export const BACKEND_VALUES = BackendSchema.options;
export const RUNTIME_VALUES = RuntimeSchema.options;
export const SERVER_COMPUTE_VALUES = ServerComputeSchema.options;
export const FRONTEND_VALUES = FrontendSchema.options;
export const ADDONS_VALUES = AddonsSchema.options;
export const PACKAGE_MANAGER_VALUES = PackageManagerSchema.options;
export const DATABASE_SETUP_VALUES = DatabaseSetupSchema.options;
export const API_VALUES = APISchema.options;
export const AUTH_VALUES = AuthSchema.options;
export const PAYMENTS_VALUES = PaymentsSchema.options;
export const EMAIL_RENDERER_VALUES = EmailRendererSchema.options;
export const EMAIL_DEPLOY_VALUES = EmailDeploySchema.options;
export const I18N_ROUTING_STRATEGY_VALUES = I18nRoutingStrategySchema.options;
export const WEB_DEPLOY_VALUES = WebDeploySchema.options;
export const SERVER_DEPLOY_VALUES = ServerDeploySchema.options;
export const DIRECTORY_CONFLICT_VALUES = DirectoryConflictSchema.options;
export const TEMPLATE_VALUES = TemplateSchema.options;
