import {
  supportsRuntimeBackend,
  supportsRuntimeDatabase,
  getPaymentsCapabilityIssue,
  supportsServerDeployRuntime,
  supportsCloudflareEmailDeploy,
  EMAIL_DEPLOY_CLOUDFLARE_REQUIRES_WORKERS,
  supportsDatabaseSetup,
  isAlchemyDeployTarget,
  isUnsupportedDeployTarget,
  getUnsupportedDeployTargetMessage,
  isProviderAddon,
  getProviderAddonIssue,
  SERVER_BACKENDS,
  CONVEX_AI_INCOMPATIBLE_FRONTENDS,
} from "@better-t-stack/types";
import {
  TASK_RUNNER_ADDONS,
  OBSERVABILITY_ADDONS,
  FULLSTACK_FRONTENDS,
  validateAddonCompatibility,
  supportsPrismaWebDeploy,
  allowedApisForFrontends,
  hasCloudflareNextPostgresConflict,
  getDesktopDeployConflict,
  TRPC_INCOMPATIBLE_FRONTENDS,
  isExampleAIAllowed,
  isExampleTodoAllowed,
  NATIVE_FRONTENDS,
  PORTLESS_BLOCKED_ADDONS,
  ROOT_SERVICE_WORKER_ADDONS,
  supportsPortlessMode,
  validateBundleAnalyzerCompatibility,
  validateSentryCompatibility,
  validateTurnstileCompatibility,
  validateAiAgentDeployCompatibility,
  validateBetterAuthPluginDatabase,
} from "@better-t-stack/types";
export {
  TASK_RUNNER_ADDONS,
  OBSERVABILITY_ADDONS,
  ROOT_SERVICE_WORKER_ADDONS,
  AI_CHAT_UI_ADDONS,
  CONVEX_BETTER_AUTH_INCOMPATIBLE_FRONTENDS,
  CONVEX_BETTER_AUTH_SUPPORTED_FRONTENDS,
  supportsEvlogAddon,
  isFrontendAllowedWithBackend,
  supportsConvexBetterAuth,
  allowedApisForFrontends,
  isExampleTodoAllowed,
  isExampleAIAllowed,
  PRISMA_COMPUTE_WEB_FRONTENDS,
  supportsPrismaWebDeploy,
  validateAddonCompatibility,
  validateBundleAnalyzerCompatibility,
  validateSentryCompatibility,
  validateTurnstileCompatibility,
  validateAiAgentDeployCompatibility,
  validateBetterAuthPluginDatabase,
  CAPTCHA_ADDONS,
  BETTER_AUTH_PLUGIN_ADDONS,
  isBetterAuthPluginAddon,
  type AddonCompatibility,
} from "@better-t-stack/types";
import { Result } from "better-result";

import type {
  Addons,
  API,
  Auth,
  Backend,
  CLIInput,
  Frontend,
  Payments,
  ProjectConfig,
  Runtime,
  ServerDeploy,
  WebDeploy,
} from "../types";
import { WEB_FRAMEWORKS } from "./compatibility";
import { ValidationError } from "./errors";

type ValidationResult = Result<void, ValidationError>;
type AddonCompatibilityConfig = Pick<
  ProjectConfig,
  | "frontend"
  | "auth"
  | "backend"
  | "runtime"
  | "webDeploy"
  | "serverDeploy"
  | "database"
  | "orm"
  | "dbSetup"
>;
function validationErr(message: string): ValidationResult {
  return Result.err(new ValidationError({ message }));
}

export function isWebFrontend(value: Frontend) {
  return WEB_FRAMEWORKS.includes(value);
}

export interface SplitFrontendsResult {
  web: Frontend[];
  native: Frontend[];
}

export function splitFrontends(values: Frontend[] = []): SplitFrontendsResult {
  const web = values.filter((f) => isWebFrontend(f));
  const native = values.filter(
    (f) => f === "native-bare" || f === "native-uniwind" || f === "native-unistyles",
  );
  return { web, native };
}

export function ensureSingleWebAndNative(frontends: Frontend[]): ValidationResult {
  const { web, native } = splitFrontends(frontends);
  if (web.length > 1) {
    return validationErr(
      "Cannot select multiple web frameworks. Choose only one of: tanstack-router, tanstack-start, react-router, next, nuxt, svelte, solid, astro",
    );
  }
  if (native.length > 1) {
    return validationErr(
      "Cannot select multiple native frameworks. Choose only one of: native-bare, native-uniwind, native-unistyles",
    );
  }
  return Result.ok(undefined);
}

export function validateSelfBackendCompatibility(
  _providedFlags: Set<string>,
  options: CLIInput,
  config: Partial<ProjectConfig>,
): ValidationResult {
  const backend = config.backend || options.backend;
  const frontends = config.frontend || options.frontend || [];

  if (backend === "self") {
    const { web, native } = splitFrontends(frontends);
    const hasSupportedWeb =
      web.length === 1 && FULLSTACK_FRONTENDS.some((frontend) => frontend === web[0]);

    if (!hasSupportedWeb) {
      return validationErr(
        "Backend 'self' (fullstack) currently only supports Next.js, TanStack Start, Nuxt, SvelteKit, Solid, and Astro frontends. Please use --frontend next, --frontend tanstack-start, --frontend nuxt, --frontend svelte, --frontend solid, or --frontend astro.",
      );
    }

    if (native.length > 1) {
      return validationErr(
        "Cannot select multiple native frameworks. Choose only one of: native-bare, native-uniwind, native-unistyles",
      );
    }
  }

  return Result.ok(undefined);
}

export function validateWorkersCompatibility(
  providedFlags: Set<string>,
  options: CLIInput,
  config: Partial<ProjectConfig>,
): ValidationResult {
  if (
    providedFlags.has("runtime") &&
    options.runtime === "workers" &&
    config.backend &&
    !supportsRuntimeBackend("workers", config.backend)
  ) {
    return validationErr(
      `Cloudflare Workers runtime (--runtime workers) is only supported with Hono or Nitro backend. Current backend: ${config.backend}. Please use '--backend hono', '--backend nitro', or choose a different runtime.`,
    );
  }

  if (
    providedFlags.has("backend") &&
    config.backend &&
    !supportsRuntimeBackend("workers", config.backend) &&
    config.runtime === "workers"
  ) {
    return validationErr(
      `Backend '${config.backend}' is not compatible with Cloudflare Workers runtime. Cloudflare Workers runtime is only supported with Hono or Nitro backend. Please use '--backend hono', '--backend nitro', or choose a different runtime.`,
    );
  }

  if (providedFlags.has("runtime") && !supportsRuntimeDatabase(options.runtime, config.database)) {
    return validationErr(
      "Cloudflare Workers runtime (--runtime workers) is not compatible with MongoDB database. MongoDB requires Prisma or Mongoose ORM, but Workers runtime only supports Drizzle or Prisma ORM. Please use a different database or runtime.",
    );
  }

  if (providedFlags.has("database") && !supportsRuntimeDatabase(config.runtime, config.database)) {
    return validationErr(
      "MongoDB database is not compatible with Cloudflare Workers runtime. MongoDB requires Prisma or Mongoose ORM, but Workers runtime only supports Drizzle or Prisma ORM. Please use a different database or runtime.",
    );
  }

  return Result.ok(undefined);
}

export function validateApiFrontendCompatibility(
  api: API | undefined,
  frontends: Frontend[] = [],
): ValidationResult {
  if (api === "trpc" && !allowedApisForFrontends(frontends).includes(api)) {
    const frontend = frontends.find((f) =>
      TRPC_INCOMPATIBLE_FRONTENDS.some((value) => value === f),
    );
    return validationErr(
      `tRPC API is not supported with '${frontend}' frontend. Please use --api orpc or --api none or remove '${frontend}' from --frontend.`,
    );
  }
  return Result.ok(undefined);
}

export function validateWebDeployRequiresWebFrontend(
  webDeploy: WebDeploy | undefined,
  hasWebFrontendFlag: boolean,
): ValidationResult {
  if (webDeploy && webDeploy !== "none" && !hasWebFrontendFlag) {
    return validationErr(
      "'--web-deploy' requires a web frontend. Please select a web frontend or set '--web-deploy none'.",
    );
  }
  return Result.ok(undefined);
}

export function validateServerDeployRequiresBackend(
  serverDeploy: ServerDeploy | undefined,
  backend: Backend | undefined,
): ValidationResult {
  if (serverDeploy && serverDeploy !== "none" && (!backend || backend === "none")) {
    return validationErr(
      "'--server-deploy' requires a backend. Please select a backend or set '--server-deploy none'.",
    );
  }
  return Result.ok(undefined);
}

/** Rejects deploy targets the schema accepts but the generator emits nothing for yet. */
export function validateDeployTargetsSupported(
  webDeploy: WebDeploy | undefined,
  serverDeploy: ServerDeploy | undefined,
): ValidationResult {
  if (isUnsupportedDeployTarget(webDeploy)) {
    return validationErr(getUnsupportedDeployTargetMessage("--web-deploy", webDeploy));
  }
  if (isUnsupportedDeployTarget(serverDeploy)) {
    return validationErr(getUnsupportedDeployTargetMessage("--server-deploy", serverDeploy));
  }
  return Result.ok(undefined);
}

/**
 * Provider addons (aws-*, cloudflare-*, neon-*) only generate output for the deploy
 * target that hosts them; reject them instead of silently dropping them.
 */
export function validateProviderAddonsAvailable(
  addons: Addons[] = [],
  config: Partial<Pick<ProjectConfig, "backend" | "webDeploy" | "serverDeploy" | "dbSetup">>,
): ValidationResult {
  for (const addon of addons) {
    if (!isProviderAddon(addon)) continue;
    const issue = getProviderAddonIssue(addon, {
      backend: config.backend,
      webDeploy: config.webDeploy,
      serverDeploy: config.serverDeploy,
      dbSetup: config.dbSetup,
    });
    if (issue) return validationErr(issue);
  }
  return Result.ok(undefined);
}

export function validateDockerServerDeploy(
  serverDeploy: ServerDeploy | undefined,
  backend: Backend | undefined,
  runtime: Runtime | undefined,
): ValidationResult {
  if (serverDeploy !== "docker") return Result.ok(undefined);

  if (backend && backend !== "none" && backend !== "nitro" && !SERVER_BACKENDS.includes(backend)) {
    return validationErr(
      "'--server-deploy docker' requires a separate server backend (hono, express, fastify, elysia, nitro). For a fullstack 'self' backend, use '--web-deploy docker' instead.",
    );
  }

  if (runtime && !supportsServerDeployRuntime(serverDeploy, runtime)) {
    return validationErr(
      "'--server-deploy docker' is not compatible with '--runtime workers'. Use '--runtime bun' or '--runtime node', or choose '--server-deploy cloudflare'.",
    );
  }

  return Result.ok(undefined);
}

export function validateVercelServerDeploy(
  serverDeploy: ServerDeploy | undefined,
  backend: Backend | undefined,
  runtime: Runtime | undefined,
): ValidationResult {
  if (serverDeploy !== "vercel") return Result.ok(undefined);

  if (backend && backend !== "none" && backend !== "nitro" && !SERVER_BACKENDS.includes(backend)) {
    return validationErr(
      "'--server-deploy vercel' requires a separate server backend (hono, express, fastify, elysia, nitro). For a fullstack 'self' backend, use '--web-deploy vercel' instead.",
    );
  }

  if (runtime && !supportsServerDeployRuntime(serverDeploy, runtime)) {
    return validationErr(
      `'--server-deploy vercel' is not compatible with '--runtime ${runtime}'. Use '--runtime node'. Bun remains supported as a package manager.`,
    );
  }

  return Result.ok(undefined);
}

export function validatePrismaServerDeploy(
  serverDeploy: ServerDeploy | undefined,
  backend: Backend | undefined,
  runtime: Runtime | undefined,
): ValidationResult {
  if (serverDeploy !== "prisma") return Result.ok(undefined);

  if (backend && backend !== "none" && backend !== "nitro" && !SERVER_BACKENDS.includes(backend)) {
    return validationErr(
      "'--server-deploy prisma' requires a separate server backend (hono, express, fastify, elysia, nitro). For a fullstack 'self' backend, use '--web-deploy prisma' instead.",
    );
  }

  if (!supportsServerDeployRuntime(serverDeploy, runtime)) {
    return validationErr(
      "'--server-deploy prisma' requires '--runtime bun' or '--runtime node'. Use '--server-deploy cloudflare' for Workers.",
    );
  }

  return Result.ok(undefined);
}

export function validatePrismaWebDeploy(
  webDeploy: WebDeploy | undefined,
  frontend: Frontend[] | undefined,
): ValidationResult {
  if (webDeploy !== "prisma" || !frontend) return Result.ok(undefined);

  if (!supportsPrismaWebDeploy(frontend)) {
    return validationErr(
      "'--web-deploy prisma' requires a supported web frontend. Choose TanStack Router, Next.js, Nuxt, Astro, React Router, TanStack Start, SvelteKit, or Solid.",
    );
  }

  return Result.ok(undefined);
}

export const AWS_WEB_FRONTENDS: readonly Frontend[] = [
  "next",
  "nuxt",
  "astro",
  "svelte",
  "solid",
  "tanstack-start",
  "react-router",
  "tanstack-router",
];

export function supportsAwsWebDeploy(frontend: readonly Frontend[]): boolean {
  return frontend.some((value) => AWS_WEB_FRONTENDS.some((allowed) => allowed === value));
}

export function validateAwsWebDeploy(
  webDeploy: WebDeploy | undefined,
  frontend: Frontend[] | undefined,
): ValidationResult {
  if (webDeploy !== "aws" || !frontend) return Result.ok(undefined);

  if (!supportsAwsWebDeploy(frontend)) {
    return validationErr(
      "'--web-deploy aws' requires a supported web frontend. Choose Next.js, Nuxt, Astro, SvelteKit, Solid, TanStack Start, React Router, or TanStack Router.",
    );
  }

  return Result.ok(undefined);
}

export function validateAwsServerDeploy(
  serverDeploy: ServerDeploy | undefined,
  backend: Backend | undefined,
  runtime: Runtime | undefined,
): ValidationResult {
  if (serverDeploy !== "aws") return Result.ok(undefined);

  if (backend && backend !== "none" && !SERVER_BACKENDS.includes(backend)) {
    return validationErr(
      "'--server-deploy aws' requires a separate server backend (hono, express, fastify, elysia). For a fullstack 'self' backend, use '--web-deploy aws' instead.",
    );
  }

  if (!supportsServerDeployRuntime(serverDeploy, runtime)) {
    return validationErr(
      "'--server-deploy aws' requires '--runtime bun', '--runtime node', or '--runtime lambda'. Use '--server-deploy cloudflare' for Workers.",
    );
  }

  return Result.ok(undefined);
}

export function validateLambdaRuntime(
  runtime: Runtime | undefined,
  serverDeploy: ServerDeploy | undefined,
  backend: Backend | undefined,
): ValidationResult {
  if (runtime !== "lambda") return Result.ok(undefined);

  if (!supportsRuntimeBackend(runtime, backend)) {
    return validationErr(
      `AWS Lambda runtime (--runtime lambda) is only supported with Hono backend (--backend hono). Current backend: ${backend}. Please use '--backend hono' or choose a different runtime.`,
    );
  }

  if (serverDeploy !== "aws") {
    return validationErr(
      "'--runtime lambda' (AWS Lambda) requires '--server-deploy aws'. Choose AWS deployment or a different runtime.",
    );
  }

  return Result.ok(undefined);
}

export function validateAuroraDatabaseSetup(
  config: Partial<
    Pick<
      ProjectConfig,
      "backend" | "database" | "dbSetup" | "serverDeploy" | "webDeploy" | "runtime" | "orm"
    >
  >,
): ValidationResult {
  if (config.dbSetup !== "aurora") return Result.ok(undefined);

  if (!supportsDatabaseSetup("aurora", config.database)) {
    return validationErr(
      "AWS Aurora setup requires PostgreSQL or MySQL database. Please use '--database postgres' or '--database mysql' or choose a different setup.",
    );
  }

  const hasAlchemyTarget =
    config.backend === "self"
      ? isAlchemyDeployTarget(config.webDeploy)
      : isAlchemyDeployTarget(config.serverDeploy);

  if (!hasAlchemyTarget) {
    return validationErr(
      "AWS Aurora setup requires an Alchemy deployment target. Use '--server-deploy cloudflare', '--server-deploy aws', or '--server-deploy prisma', or for a fullstack backend an Alchemy '--web-deploy'.",
    );
  }

  const isWorkerConsumer =
    config.runtime === "workers" ||
    (config.backend === "self" && config.webDeploy === "cloudflare");

  if (isWorkerConsumer && config.orm === "prisma") {
    return validationErr(
      "AWS Aurora with the Cloudflare Workers runtime supports Drizzle ORM only: Prisma has no Aurora Data API adapter. Use '--orm drizzle' or a different runtime.",
    );
  }

  if (isWorkerConsumer && config.database === "mysql") {
    return validationErr(
      "AWS Aurora with the Cloudflare Workers runtime supports PostgreSQL only: Drizzle's RDS Data API driver is PostgreSQL-only. Use '--database postgres' or a different runtime.",
    );
  }

  return Result.ok(undefined);
}

export function validateCloudflareWebDeployKnownIssues(
  config: Partial<Pick<ProjectConfig, "database" | "dbSetup" | "frontend" | "orm" | "webDeploy">>,
): ValidationResult {
  if (hasCloudflareNextPostgresConflict(config)) {
    return validationErr(
      "This Prisma PostgreSQL setup with Next.js on Cloudflare is temporarily unavailable because OpenNext does not preserve pg-cloudflare's workerd files. Use Neon or Prisma Postgres, choose another Cloudflare frontend, or choose Prisma, Docker, or Vercel deployment.",
    );
  }

  return Result.ok(undefined);
}

export function validateDockerWebDeployDesktopAddons(
  webDeploy: WebDeploy | undefined,
  addons: Addons[] | undefined,
  frontend: Frontend[] | undefined,
  backend: Backend | undefined,
  auth: Auth | undefined,
): ValidationResult {
  const conflict = getDesktopDeployConflict(webDeploy, addons, frontend, backend, auth);
  if (webDeploy !== "docker" || !conflict) return Result.ok(undefined);
  const { selectedDesktopAddons: desktopAddons, affectedFrontend: affected } = conflict;

  return validationErr(
    `'--web-deploy docker' is not compatible with the ${desktopAddons.join(", ")} addon on '${affected}' because desktop addons switch the web build to a static export, which the docker image cannot serve. Remove the addon or use the static-serving tanstack-router frontend.`,
  );
}

export function validatePrismaWebDeployDesktopAddons(
  webDeploy: WebDeploy | undefined,
  addons: Addons[] | undefined,
  frontend: Frontend[] | undefined,
): ValidationResult {
  const conflict = getDesktopDeployConflict(webDeploy, addons, frontend);
  if (webDeploy !== "prisma" || !conflict) return Result.ok(undefined);
  const { selectedDesktopAddons: desktopAddons, affectedFrontend: affected } = conflict;

  return validationErr(
    `'--web-deploy prisma' is not compatible with the ${desktopAddons.join(", ")} addon on '${affected}' because desktop addons replace its executable server output with a static export, while Prisma Compute requires an executable server artifact. Remove the addon or choose a server deployment that supports this desktop build.`,
  );
}

export function validatePortlessCompatibility(config: Partial<ProjectConfig>): ValidationResult {
  if (!config.portless) return Result.ok(undefined);

  const frontend = config.frontend ?? [];
  const addons = config.addons ?? [];
  const backend = config.backend ?? "none";
  const runtime = config.runtime ?? "none";
  const webDeploy = config.webDeploy ?? "none";
  const serverDeploy = config.serverDeploy ?? "none";

  if (supportsPortlessMode({ frontend, addons, backend, runtime, webDeploy, serverDeploy })) {
    return Result.ok(undefined);
  }

  const nativeFrontend = frontend.find((value) =>
    NATIVE_FRONTENDS.some((native) => native === value),
  );
  if (nativeFrontend) {
    return validationErr(
      `Portless dev mode is not compatible with the native frontend '${nativeFrontend}'. Remove --portless or choose a different frontend.`,
    );
  }

  const blockedAddon = addons.find((value) =>
    PORTLESS_BLOCKED_ADDONS.some((blocked) => blocked === value),
  );
  if (blockedAddon) {
    return validationErr(
      `Portless dev mode is not compatible with the '${blockedAddon}' addon. Remove --portless or choose a different addon.`,
    );
  }

  if (backend === "convex") {
    return validationErr(
      "Portless dev mode is not compatible with the Convex backend. Remove --portless or choose a different backend.",
    );
  }

  if (runtime === "workers") {
    return validationErr(
      "Portless dev mode is not compatible with the Cloudflare Workers runtime. Remove --portless or choose a different runtime.",
    );
  }

  if (webDeploy === "docker") {
    return validationErr(
      "Portless dev mode is not compatible with '--web-deploy docker'. Remove --portless or choose a different deployment.",
    );
  }

  if (serverDeploy === "docker") {
    return validationErr(
      "Portless dev mode is not compatible with '--server-deploy docker'. Remove --portless or choose a different deployment.",
    );
  }

  return validationErr(
    "Portless dev mode is not compatible with the selected configuration. Remove --portless or choose a different configuration.",
  );
}

export function getCompatibleAddons(
  allAddons: Addons[],
  frontend: Frontend[],
  existingAddons: Addons[] = [],
  auth?: Auth,
  backend?: Backend,
  runtime?: Runtime,
) {
  return allAddons.filter((addon) => {
    if (existingAddons.includes(addon)) return false;

    if (addon === "none") return false;
    if (
      OBSERVABILITY_ADDONS.includes(addon) &&
      existingAddons.some((existing) => OBSERVABILITY_ADDONS.includes(existing))
    )
      return false;

    if (
      (TASK_RUNNER_ADDONS as readonly Addons[]).includes(addon) &&
      existingAddons.some((existingAddon) =>
        (TASK_RUNNER_ADDONS as readonly Addons[]).includes(existingAddon),
      )
    ) {
      return false;
    }

    if (
      ROOT_SERVICE_WORKER_ADDONS.includes(addon) &&
      existingAddons.some(
        (existing) => existing !== addon && ROOT_SERVICE_WORKER_ADDONS.includes(existing),
      )
    ) {
      return false;
    }

    if (addon === "eslint" && existingAddons.includes("vite-plus")) return false;
    if (addon === "vite-plus" && existingAddons.includes("eslint")) return false;
    if (addon === "vitest" && existingAddons.includes("vite-plus")) return false;
    if (addon === "vite-plus" && existingAddons.includes("vitest")) return false;

    const { isCompatible } = validateAddonCompatibility(addon, frontend, auth, backend, runtime);
    return isCompatible;
  });
}

export function validateAddonsAgainstFrontends(
  addons: Addons[] = [],
  frontends: Frontend[] = [],
  auth?: Auth,
  backend?: Backend,
  runtime?: Runtime,
): ValidationResult {
  const selectedTaskRunners = addons.filter((addon) =>
    (TASK_RUNNER_ADDONS as readonly Addons[]).includes(addon),
  );
  if (selectedTaskRunners.length > 1) {
    return validationErr(
      "Cannot combine 'turborepo', 'nx', and 'vite-plus' addons. Choose one task runner.",
    );
  }

  if (addons.includes("eslint") && addons.includes("vite-plus")) {
    return validationErr(
      "Cannot combine 'eslint' and 'vite-plus' addons. Vite+ already provides linting and formatting.",
    );
  }

  if (addons.includes("vitest") && addons.includes("vite-plus")) {
    return validationErr(
      "Cannot combine 'vitest' and 'vite-plus' addons. Vite+ already runs Vitest through `vp test`.",
    );
  }

  if (addons.includes("commitlint") && !addons.includes("husky") && !addons.includes("lefthook")) {
    return validationErr(
      "The 'commitlint' addon runs from a commit-msg hook. Add 'husky' or 'lefthook' as well.",
    );
  }

  if (ROOT_SERVICE_WORKER_ADDONS.every((addon) => addons.includes(addon))) {
    return validationErr(
      "Cannot combine 'pwa' and 'onesignal' addons. Both register a service worker at the site root.",
    );
  }

  for (const addon of addons) {
    if (addon === "none") continue;
    const compatibility = validateAddonCompatibility(addon, frontends, auth, backend, runtime);
    if (!compatibility.isCompatible) {
      return validationErr(`Incompatible addon/frontend combination: ${compatibility.reason}`);
    }
  }
  return Result.ok(undefined);
}

export function validateAddonsAgainstConfig(
  addons: Addons[] = [],
  config: Partial<AddonCompatibilityConfig>,
): ValidationResult {
  const addonResult = validateAddonsAgainstFrontends(
    addons,
    config.frontend ?? [],
    config.auth,
    config.backend,
    config.runtime,
  );
  if (addonResult.isErr()) return addonResult;

  const providerAddonResult = validateProviderAddonsAvailable(addons, config);
  if (providerAddonResult.isErr()) return providerAddonResult;

  if (addons.includes("turnstile")) {
    const turnstile = validateTurnstileCompatibility({
      webDeploy: config.webDeploy,
      serverDeploy: config.serverDeploy,
      backend: config.backend,
    });
    if (!turnstile.isCompatible) return validationErr(turnstile.reason);
  }

  if (addons.includes("sentry")) {
    const sentry = validateSentryCompatibility({
      webDeploy: config.webDeploy,
      frontend: config.frontend,
    });
    if (!sentry.isCompatible) return validationErr(sentry.reason);
  }

  if (addons.includes("bundle-analyzer")) {
    const analyzer = validateBundleAnalyzerCompatibility({
      frontend: config.frontend,
      webDeploy: config.webDeploy,
    });
    if (!analyzer.isCompatible) return validationErr(analyzer.reason);
  }
  const aiAgent = validateAiAgentDeployCompatibility({
    addons,
    backend: config.backend,
    webDeploy: config.webDeploy,
    serverDeploy: config.serverDeploy,
  });
  if (!aiAgent.isCompatible) return validationErr(aiAgent.reason);

  for (const addon of addons) {
    const database = validateBetterAuthPluginDatabase(addon, config);
    if (!database.isCompatible) return validationErr(database.reason);
  }

  const cloudflareResult = validateCloudflareWebDeployKnownIssues(config);
  if (cloudflareResult.isErr()) return cloudflareResult;

  const dockerResult = validateDockerWebDeployDesktopAddons(
    config.webDeploy,
    addons,
    config.frontend,
    config.backend,
    config.auth,
  );
  if (dockerResult.isErr()) return dockerResult;

  return validatePrismaWebDeployDesktopAddons(config.webDeploy, addons, config.frontend);
}

export function validatePaymentsCompatibility(
  payments: Payments | undefined,
  auth: Auth | undefined,
  backend: Backend | undefined,
  frontends: Frontend[] = [],
): ValidationResult {
  if (!payments || payments === "none") return Result.ok(undefined);

  const issue = getPaymentsCapabilityIssue(payments, {
    auth,
    backend,
    frontend: frontends,
  });

  if (issue) {
    return validationErr(issue);
  }

  return Result.ok(undefined);
}

export function validateEmailDeployCompatibility(
  config: Partial<Pick<ProjectConfig, "emailDeploy" | "backend" | "webDeploy" | "serverDeploy">>,
): ValidationResult {
  if (config.emailDeploy !== "cloudflare") return Result.ok(undefined);

  if (!supportsCloudflareEmailDeploy(config.backend, config.webDeploy, config.serverDeploy)) {
    return validationErr(EMAIL_DEPLOY_CLOUDFLARE_REQUIRES_WORKERS);
  }

  return Result.ok(undefined);
}

export function validateExamplesCompatibility(
  examples: string[] | undefined,
  backend: ProjectConfig["backend"] | undefined,
  database: ProjectConfig["database"] | undefined,
  frontend?: Frontend[],
  api?: API,
): ValidationResult {
  const examplesArr = examples ?? [];
  if (examplesArr.length === 0 || examplesArr.includes("none")) return Result.ok(undefined);

  if (examplesArr.includes("todo") && !isExampleTodoAllowed(backend, database, api)) {
    if (database === "none") {
      return validationErr(
        "The 'todo' example requires a database. Cannot use --examples todo when database is 'none'.",
      );
    }
    if (api === "none") {
      return validationErr(
        "The 'todo' example requires an API layer (tRPC or oRPC). Cannot use --examples todo when api is 'none'.",
      );
    }
  }

  if (
    examplesArr.includes("ai") &&
    !isExampleAIAllowed(backend, frontend) &&
    frontend?.includes("solid")
  ) {
    return validationErr("The 'ai' example is not compatible with the Solid frontend.");
  }

  if (
    examplesArr.includes("ai") &&
    !isExampleAIAllowed(backend, frontend) &&
    frontend?.includes("astro")
  ) {
    return validationErr("The 'ai' example is not compatible with the Astro frontend.");
  }

  if (examplesArr.includes("ai") && backend === "none") {
    return validationErr("The 'ai' example requires a backend.");
  }

  // Convex AI example only supports React-based frontends
  if (examplesArr.includes("ai") && backend === "convex") {
    const frontendArr = frontend ?? [];
    if (frontendArr.some((f) => CONVEX_AI_INCOMPATIBLE_FRONTENDS.some((value) => value === f))) {
      return validationErr(
        "The 'ai' example with Convex backend only supports React-based frontends (Next.js, TanStack Router, TanStack Start, React Router). Svelte and Nuxt are not supported with Convex AI.",
      );
    }
  }

  return Result.ok(undefined);
}
