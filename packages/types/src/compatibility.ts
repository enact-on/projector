import { desktopWebFrontends } from "./constants";
import {
  getPaymentProvider,
  getPaymentsAuthRequirementMessage,
  getPaymentsConvexRequirementMessage,
  getPaymentsNativeRequirementMessage,
  getPaymentsReactRequirementMessage,
  isPaymentProvider,
} from "./payment-providers";
import type {
  Addons,
  API,
  Auth,
  Payments,
  WebDeploy,
  ServerDeploy,
  Backend,
  Database,
  DatabaseSetup,
  Frontend,
  ORM,
  ProjectConfig,
  Runtime,
} from "./types";

export const TASK_RUNNER_ADDONS: readonly Addons[] = ["turborepo", "nx", "vite-plus"];
export const OBSERVABILITY_ADDONS: readonly Addons[] = ["evlog", "axiom"];
export const STATIC_DESKTOP_ADDONS: readonly Addons[] = ["tauri", "electrobun"];
export const TURNSTILE_BACKENDS: readonly Backend[] = ["self", "hono"];
/** Captcha providers for Better Auth's captcha plugin; only one can be active. */
export const CAPTCHA_ADDONS: readonly Addons[] = ["turnstile", "recaptcha"];
/**
 * Better Auth plugin addons. Each wires a server plugin, its client plugin, the database schema it
 * needs, and the React screens that drive it.
 */
export const BETTER_AUTH_PLUGIN_ADDONS = [
  "auth-organization",
  "auth-admin",
  "auth-two-factor",
  "auth-passkey",
  "auth-magic-link",
  "auth-email-otp",
  "auth-social",
  "auth-emails",
] as const satisfies readonly Addons[];
export type BetterAuthPluginAddon = (typeof BETTER_AUTH_PLUGIN_ADDONS)[number];
/** Addons that send auth email (links or codes) through the generated `sendAuthEmail` helper. */
export const AUTH_EMAIL_ADDONS: readonly Addons[] = [
  "auth-organization",
  "auth-magic-link",
  "auth-email-otp",
  "auth-emails",
];
/** Web frontends whose generated screens cover the Better Auth plugin addons and reCAPTCHA. */
export const BETTER_AUTH_PLUGIN_FRONTENDS = [
  "next",
  "tanstack-router",
  "tanstack-start",
  "react-router",
] as const satisfies readonly Frontend[];

export function isBetterAuthPluginAddon(addon: Addons): addon is BetterAuthPluginAddon {
  return BETTER_AUTH_PLUGIN_ADDONS.some((value) => value === addon);
}
const TURNSTILE_NATIVE_FRONTENDS: readonly Frontend[] = [
  "native-bare",
  "native-uniwind",
  "native-unistyles",
];
const TAURI_STATIC_EXPORT_FRONTENDS: readonly Frontend[] = ["next", "tanstack-start"];

export const CONVEX_BETTER_AUTH_INCOMPATIBLE_FRONTENDS = [
  "nuxt",
  "svelte",
  "solid",
  "astro",
] as const;

export const CONVEX_BETTER_AUTH_SUPPORTED_FRONTENDS = [
  "tanstack-router",
  "react-router",
  "tanstack-start",
  "next",
  "native-bare",
  "native-uniwind",
  "native-unistyles",
] as const;

// Frontends that support backend="self" (fullstack mode with built-in server routes)
export const FULLSTACK_FRONTENDS = [
  "next",
  "tanstack-start",
  "nuxt",
  "svelte",
  "solid",
  "astro",
] as const satisfies readonly Frontend[];

export type FullstackFrontend = (typeof FULLSTACK_FRONTENDS)[number];

export const NATIVE_FRONTENDS: readonly Frontend[] = [
  "native-bare",
  "native-uniwind",
  "native-unistyles",
];

export const PORTLESS_BLOCKED_ADDONS: readonly Addons[] = ["tauri", "electrobun"];

export const SERVER_BACKENDS: readonly Backend[] = ["hono", "express", "fastify", "elysia"];
const EVLOG_FULLSTACK_FRONTENDS: readonly Frontend[] = [
  "next",
  "tanstack-start",
  "nuxt",
  "svelte",
  "astro",
];

export const CLERK_INCOMPATIBLE_FRONTENDS = CONVEX_BETTER_AUTH_INCOMPATIBLE_FRONTENDS;
export const CLERK_SUPPORTED_FRONTENDS = CONVEX_BETTER_AUTH_SUPPORTED_FRONTENDS;
export const TRPC_INCOMPATIBLE_FRONTENDS = ["nuxt", "svelte", "solid", "astro"] as const;
export const CONVEX_INCOMPATIBLE_FRONTENDS = ["solid", "astro"] as const;
export const AI_INCOMPATIBLE_FRONTENDS = ["solid", "astro"] as const;
export const CONVEX_AI_INCOMPATIBLE_FRONTENDS = ["solid", "astro", "svelte", "nuxt"] as const;
export const DESKTOP_STATIC_EXPORT_FRONTENDS: readonly Frontend[] = [
  "next",
  "svelte",
  "astro",
  "react-router",
];
const evlogCompatibilityMessage =
  "The observability addons support Hono, Express, Fastify, Elysia, or backend self with Next.js, TanStack Start, Nuxt, SvelteKit, or Astro. Convex and backend none are not supported yet.";

export const ADDON_COMPATIBILITY = {
  pwa: ["tanstack-router", "react-router", "solid", "next"],
  tauri: desktopWebFrontends,
  electrobun: desktopWebFrontends,
  biome: [],
  husky: [],
  lefthook: [],
  turborepo: [],
  nx: [],
  "vite-plus": [],
  starlight: [],
  ultracite: [],
  mcp: [],
  oxlint: [],
  eslint: [],
  fumadocs: [],
  opentui: [],
  wxt: [],
  skills: [],
  evlog: [],
  axiom: [],
  turnstile: [],
  recaptcha: BETTER_AUTH_PLUGIN_FRONTENDS,
  "auth-organization": BETTER_AUTH_PLUGIN_FRONTENDS,
  "auth-admin": BETTER_AUTH_PLUGIN_FRONTENDS,
  "auth-two-factor": BETTER_AUTH_PLUGIN_FRONTENDS,
  "auth-passkey": BETTER_AUTH_PLUGIN_FRONTENDS,
  "auth-magic-link": BETTER_AUTH_PLUGIN_FRONTENDS,
  "auth-email-otp": BETTER_AUTH_PLUGIN_FRONTENDS,
  "auth-social": BETTER_AUTH_PLUGIN_FRONTENDS,
  "auth-emails": BETTER_AUTH_PLUGIN_FRONTENDS,
  "cloudflare-durable-objects": [],
  "cloudflare-containers": [],
  "cloudflare-sandboxes": [],
  "cloudflare-r2": [],
  "cloudflare-kv": [],
  "cloudflare-queues": [],
  "cloudflare-workers-ai": [],
  "cloudflare-ai-search": [],
  "cloudflare-flagship": [],
  "cloudflare-pipelines": [],
  "cloudflare-stream": [],
  "cloudflare-realtime-kit": [],
  "aws-lambda-microvm": [],
  "aws-s3": [],
  "aws-bedrock": [],
  "aws-sns": [],
  "aws-sqs": [],
  "aws-kinesis": [],
  "aws-eventbridge": [],
  "aws-scheduler": [],
  "aws-cloudfront": [],
  "aws-elasticache": [],
  "fly-sprites": [],
  "fly-redis": [],
  "fly-tigris": [],
  "railway-redis": [],
  "railway-buckets": [],
  "railway-sandboxes": [],
  "neon-ai-gateway": [],
  "neon-buckets": [],
  "prisma-buckets": [],
  varlock: [],
  none: [],
} as const;

export function supportsEvlogAddon(
  frontend: readonly Frontend[] = [],
  backend?: Backend,
  _runtime?: Runtime,
) {
  if (!backend) return true;

  if (SERVER_BACKENDS.some((value) => value === backend)) {
    return true;
  }

  if (backend === "self") {
    if (frontend.length === 0) return true;
    return frontend.some((f) => EVLOG_FULLSTACK_FRONTENDS.some((value) => value === f));
  }

  return false;
}

export function isFrontendAllowedWithBackend(frontend: Frontend, backend?: Backend, auth?: Auth) {
  if (backend === "convex") {
    if (
      auth === "better-auth" &&
      CONVEX_BETTER_AUTH_INCOMPATIBLE_FRONTENDS.some((value) => value === frontend)
    ) {
      return false;
    }

    if (CONVEX_INCOMPATIBLE_FRONTENDS.some((value) => value === frontend)) return false;
  }

  if (auth === "clerk") {
    const incompatibleFrontends = CLERK_INCOMPATIBLE_FRONTENDS;
    if (incompatibleFrontends.some((value) => value === frontend)) return false;
  }

  return true;
}

export function supportsConvexBetterAuth(frontends: readonly Frontend[] = []) {
  return frontends.some((frontend) =>
    CONVEX_BETTER_AUTH_SUPPORTED_FRONTENDS.some((value) => value === frontend),
  );
}

export function allowedApisForFrontends(frontends: readonly Frontend[] = []): API[] {
  return frontends.some((frontend) =>
    TRPC_INCOMPATIBLE_FRONTENDS.some((value) => value === frontend),
  )
    ? ["orpc", "none"]
    : ["trpc", "orpc", "none"];
}

export function isExampleTodoAllowed(backend?: Backend, database?: Database, api?: API) {
  // Convex handles its own data layer, no need for database or API
  if (backend === "convex") return true;
  // Todo requires both database and API to communicate
  if (database === "none" || api === "none") return false;
  return true;
}

export function isExampleAIAllowed(backend?: Backend, frontends: readonly Frontend[] = []) {
  return (
    backend !== "none" &&
    !frontends.some(
      (frontend) =>
        AI_INCOMPATIBLE_FRONTENDS.some((value) => value === frontend) ||
        (backend === "convex" &&
          CONVEX_AI_INCOMPATIBLE_FRONTENDS.some((value) => value === frontend)),
    )
  );
}

export const PRISMA_COMPUTE_WEB_FRONTENDS: readonly Frontend[] = [
  "tanstack-router",
  "next",
  "nuxt",
  "astro",
  "react-router",
  "tanstack-start",
  "svelte",
  "solid",
];

export function supportsPrismaWebDeploy(frontend: readonly Frontend[]): boolean {
  return frontend.some((value) =>
    PRISMA_COMPUTE_WEB_FRONTENDS.some((frontend) => frontend === value),
  );
}

export type AddonCompatibility = { isCompatible: true } | { isCompatible: false; reason: string };

export function validateAddonCompatibility(
  addon: Addons,
  frontend: readonly Frontend[],
  auth?: Auth,
  backend?: Backend,
  runtime?: Runtime,
): AddonCompatibility {
  if (
    OBSERVABILITY_ADDONS.some((value) => value === addon) &&
    !supportsEvlogAddon(frontend, backend, runtime)
  ) {
    return {
      isCompatible: false,
      reason: evlogCompatibilityMessage,
    };
  }

  if (
    STATIC_DESKTOP_ADDONS.some((value) => value === addon) &&
    auth === "clerk" &&
    frontend.includes("react-router")
  ) {
    return {
      isCompatible: false,
      reason: `${addon} addon forces React Router into a static export, but Clerk on React Router requires SSR middleware. Remove the addon or use a different auth/frontend.`,
    };
  }

  if (backend === "self" && STATIC_DESKTOP_ADDONS.some((value) => value === addon)) {
    return {
      isCompatible: false,
      reason: `${addon} addon requires a separate backend or no backend because backend 'self' emits server routes that cannot be bundled as static desktop assets.`,
    };
  }

  if (addon === "tauri" && isTauriBlockedByConvexBetterAuth(frontend, backend, auth)) {
    return {
      isCompatible: false,
      reason:
        "tauri addon is not compatible with Convex Better Auth on Next.js or TanStack Start because those templates use server auth bootstrap and cannot be exported as static desktop assets.",
    };
  }

  if (addon === "turnstile") {
    if (auth !== "better-auth") {
      return { isCompatible: false, reason: "The turnstile addon requires Better Auth." };
    }
    if (backend !== undefined && !TURNSTILE_BACKENDS.some((value) => value === backend)) {
      return {
        isCompatible: false,
        reason:
          "The turnstile addon requires a fullstack 'self' backend, or a Hono backend deployed to Cloudflare Workers.",
      };
    }
    if (backend === "hono" && runtime !== undefined && runtime !== "workers") {
      return {
        isCompatible: false,
        reason:
          "The turnstile addon requires the 'workers' runtime for a Hono backend so Alchemy can provision the Turnstile secret on Cloudflare.",
      };
    }
    if (frontend.some((value) => TURNSTILE_NATIVE_FRONTENDS.some((native) => native === value))) {
      return {
        isCompatible: false,
        reason:
          "The turnstile addon supports web frontends only; native frontends cannot render Turnstile.",
      };
    }
  }

  if (addon === "recaptcha" || isBetterAuthPluginAddon(addon)) {
    if (auth !== undefined && auth !== "better-auth") {
      return { isCompatible: false, reason: `The ${addon} addon requires Better Auth.` };
    }
    if (backend === "convex") {
      return {
        isCompatible: false,
        reason: `The ${addon} addon does not support Convex yet; Convex Better Auth keeps its schema in the Convex component.`,
      };
    }
    if (backend === "none") {
      return { isCompatible: false, reason: `The ${addon} addon requires a backend.` };
    }
  }

  if (!Object.hasOwn(ADDON_COMPATIBILITY, addon))
    return { isCompatible: false, reason: `Unknown addon: ${addon}` };
  const compatibleFrontends = ADDON_COMPATIBILITY[addon];

  if (compatibleFrontends.length > 0) {
    const hasCompatibleFrontend = frontend.some((f) =>
      compatibleFrontends.some((value) => value === f),
    );

    if (!hasCompatibleFrontend) {
      const frontendList = compatibleFrontends.join(", ");
      return {
        isCompatible: false,
        reason: `${addon} addon requires one of these frontends: ${frontendList}`,
      };
    }
  }

  return { isCompatible: true };
}

/**
 * Better Auth plugin addons store users, organizations, passkeys, and rate-limit counters through
 * the generated ORM schema, so they need a database with Drizzle, Prisma, or Mongoose.
 */
export function validateBetterAuthPluginDatabase(
  addon: Addons,
  config: { database?: Database; orm?: ORM },
): AddonCompatibility {
  if (!isBetterAuthPluginAddon(addon)) return { isCompatible: true };
  if (config.database === "none" || config.orm === "none") {
    return {
      isCompatible: false,
      reason: `The ${addon} addon requires a database and an ORM so Better Auth can store its tables.`,
    };
  }
  return { isCompatible: true };
}

export function validateTurnstileCompatibility(config: {
  webDeploy?: WebDeploy;
  serverDeploy?: ServerDeploy;
  backend?: Backend;
}): AddonCompatibility {
  if (config.webDeploy !== "cloudflare") {
    return {
      isCompatible: false,
      reason:
        "The turnstile addon requires '--web-deploy cloudflare' so the widget sitekey can be provisioned and delivered by Alchemy.",
    };
  }
  if (config.backend !== "self" && config.serverDeploy !== "cloudflare") {
    return {
      isCompatible: false,
      reason:
        "The turnstile addon requires a fullstack 'self' backend or '--server-deploy cloudflare' so the Turnstile secret can be provisioned by Alchemy.",
    };
  }
  return { isCompatible: true };
}

export function supportsClerkFrontend(frontends: readonly Frontend[]) {
  return frontends.every(
    (frontend) =>
      frontend === "none" || CLERK_SUPPORTED_FRONTENDS.some((value) => value === frontend),
  );
}

export function supportsClerkBackend(
  backend: Backend | undefined,
  frontends: readonly Frontend[] = [],
) {
  if (!backend) return true;
  if (backend === "self")
    return (
      frontends.length === 0 ||
      frontends.some((frontend) => frontend === "next" || frontend === "tanstack-start")
    );
  return (
    backend === "convex" ||
    backend === "nitro" ||
    SERVER_BACKENDS.some((value) => value === backend)
  );
}

export function isTauriBlockedByConvexBetterAuth(
  frontends: readonly Frontend[],
  backend?: Backend,
  auth?: Auth,
) {
  return (
    backend === "convex" &&
    auth === "better-auth" &&
    frontends.some((frontend) => TAURI_STATIC_EXPORT_FRONTENDS.some((value) => value === frontend))
  );
}

export function hasCloudflareNextPostgresConflict(config: {
  webDeploy?: WebDeploy;
  frontend?: readonly Frontend[];
  database?: Database;
  orm?: ORM;
  dbSetup?: DatabaseSetup;
}) {
  return (
    config.webDeploy === "cloudflare" &&
    !!config.frontend?.includes("next") &&
    config.database === "postgres" &&
    config.orm === "prisma" &&
    config.dbSetup !== "neon" &&
    config.dbSetup !== "prisma-postgres"
  );
}

export function getDesktopDeployConflict(
  deploy: WebDeploy | ServerDeploy | undefined,
  addons: readonly Addons[] = [],
  frontends: readonly Frontend[] = [],
  backend?: Backend,
  auth?: Auth,
) {
  if (deploy !== "docker" && deploy !== "prisma") return null;
  const selectedDesktopAddons = addons.filter((addon) =>
    STATIC_DESKTOP_ADDONS.some((value) => value === addon),
  );
  const affectedFrontend = frontends.find((frontend) =>
    DESKTOP_STATIC_EXPORT_FRONTENDS.some((value) => value === frontend),
  );
  if (!selectedDesktopAddons.length || !affectedFrontend) return null;
  // Electrobun retains Next.js standalone output for Convex's server auth bootstrap.
  if (
    deploy === "docker" &&
    affectedFrontend === "next" &&
    !selectedDesktopAddons.includes("tauri") &&
    backend === "convex" &&
    auth === "better-auth"
  )
    return null;
  return { affectedFrontend, selectedDesktopAddons };
}

const ORM_DATABASES = {
  none: ["none"],
  drizzle: ["sqlite", "postgres", "mysql"],
  prisma: ["sqlite", "postgres", "mysql", "mongodb"],
  mongoose: ["mongodb"],
} as const satisfies Record<ORM, readonly Database[]>;

export function supportsOrmDatabase(orm: ORM, database: Database) {
  return ORM_DATABASES[orm].some((value) => value === database);
}

const DATABASE_SETUP_DATABASES = {
  turso: ["sqlite"],
  d1: ["sqlite"],
  neon: ["postgres"],
  supabase: ["postgres"],
  "prisma-postgres": ["postgres"],
  planetscale: ["postgres", "mysql"],
  "mongodb-atlas": ["mongodb"],
  docker: ["postgres", "mysql", "mongodb"],
  aurora: ["postgres", "mysql"],
  fly: ["postgres"],
  railway: ["postgres", "mysql", "mongodb"],
} as const satisfies Record<Exclude<DatabaseSetup, "none">, readonly Database[]>;

export function supportsDatabaseSetup(dbSetup: DatabaseSetup, database: Database | undefined) {
  return (
    dbSetup === "none" ||
    (!!database && getDatabaseSetupDatabases(dbSetup).some((value) => value === database))
  );
}

const FUNCTION_RUNTIMES: readonly Runtime[] = ["workers", "lambda"];

export function supportsRuntimeBackend(runtime: Runtime | undefined, backend: Backend | undefined) {
  if (!runtime || !backend) return true;
  if (getBackendDisabledOptions(backend).some((key) => key === "runtime"))
    return runtime === "none";
  if (FUNCTION_RUNTIMES.some((value) => value === runtime)) return backend === "hono";
  return runtime !== "none";
}

export function supportsRuntimeDatabase(
  runtime: Runtime | undefined,
  database: Database | undefined,
) {
  return runtime !== "workers" || database !== "mongodb";
}

export function supportsDatabaseSetupRuntime(
  dbSetup: DatabaseSetup,
  runtime?: Runtime,
  backend?: Backend,
) {
  if (dbSetup === "docker") return runtime !== "workers";
  if (dbSetup === "d1") return runtime === "workers" || backend === "self";
  return true;
}

export function supportsServerDeployRuntime(
  deploy: WebDeploy | ServerDeploy | undefined,
  runtime: Runtime | undefined,
) {
  if (!deploy) return true;
  if (deploy === "none") return runtime !== "workers" && runtime !== "lambda";
  if (deploy === "cloudflare") return runtime === "workers";
  // Generated Vercel server services target Node.js.
  if (deploy === "vercel") return runtime === "node";
  if (deploy === "aws") return runtime === "bun" || runtime === "node" || runtime === "lambda";
  if (deploy === "hetzner" || deploy === "fly" || deploy === "railway" || deploy === "neon") {
    return runtime === "bun" || runtime === "node";
  }
  return runtime === "bun" || runtime === "node";
}

export const REACT_WEB_FRONTENDS: readonly Frontend[] = [
  "next",
  "tanstack-router",
  "react-router",
  "tanstack-start",
];

export function hasReactWebFrontend(frontend?: readonly Frontend[]) {
  return (frontend ?? []).some((candidate) => REACT_WEB_FRONTENDS.includes(candidate));
}

export function isNativeOnlyFrontend(frontend?: readonly Frontend[]) {
  const selections = (frontend ?? []).filter((candidate) => candidate !== "none");
  return selections.length > 0 && selections.every((candidate) => candidate.startsWith("native-"));
}

export function supportsPaymentsAuth(payments?: Payments, auth?: Auth) {
  if (!isPaymentProvider(payments)) return true;
  return !getPaymentProvider(payments).requiresBetterAuth || auth === "better-auth";
}

export function supportsPaymentsBackend(payments?: Payments, backend?: Backend) {
  if (!isPaymentProvider(payments)) return true;
  if (getPaymentProvider(payments).supportsConvex) return true;
  return backend !== "convex";
}

export function supportsPaymentsFrontend(payments?: Payments, frontend?: readonly Frontend[]) {
  if (!isPaymentProvider(payments)) return true;
  const meta = getPaymentProvider(payments);
  if (meta.supportsNative && !meta.reactWebOnly) return true;
  if (isNativeOnlyFrontend(frontend)) return false;
  if (meta.reactWebOnly && !hasReactWebFrontend(frontend)) return false;
  return true;
}

export type PaymentsCapabilityContext = {
  readonly auth?: Auth;
  readonly backend?: Backend;
  readonly frontend?: readonly Frontend[];
};

/** Returns the first capability violation message for a concrete provider, or null. */
export function getPaymentsCapabilityIssue(
  payments: Payments | undefined,
  context: PaymentsCapabilityContext,
): string | null {
  if (!isPaymentProvider(payments)) return null;
  if (!supportsPaymentsAuth(payments, context.auth)) {
    return getPaymentsAuthRequirementMessage(payments);
  }
  if (!supportsPaymentsBackend(payments, context.backend)) {
    return getPaymentsConvexRequirementMessage(payments);
  }
  if (!supportsPaymentsFrontend(payments, context.frontend)) {
    return isNativeOnlyFrontend(context.frontend)
      ? getPaymentsNativeRequirementMessage(payments)
      : getPaymentsReactRequirementMessage(payments);
  }
  return null;
}

export const EMAIL_DEPLOY_CLOUDFLARE_REQUIRES_WORKERS =
  "'--email-deploy cloudflare' requires a Cloudflare Workers deployment (--server-deploy cloudflare, or --backend self --web-deploy cloudflare).";

export function supportsCloudflareEmailDeploy(
  backend?: Backend,
  webDeploy?: WebDeploy,
  serverDeploy?: ServerDeploy,
) {
  return serverDeploy === "cloudflare" || (backend === "self" && webDeploy === "cloudflare");
}

const BACKEND_DISABLED_OPTIONS = {
  convex: ["runtime", "database", "orm", "api", "dbSetup", "serverDeploy"],
  none: ["runtime", "database", "orm", "api", "auth", "payments", "dbSetup", "serverDeploy"],
  self: ["runtime", "serverDeploy"],
} as const satisfies Partial<Record<Backend, readonly (keyof ProjectConfig)[]>>;

export function getBackendDisabledOptions(backend: Backend) {
  return (
    Object.entries(BACKEND_DISABLED_OPTIONS).find(([candidate]) => candidate === backend)?.[1] ?? []
  );
}

export function getDatabaseSetupDatabases(dbSetup: DatabaseSetup) {
  return dbSetup === "none" ? [] : DATABASE_SETUP_DATABASES[dbSetup];
}

/**
 * Portless dev mode relies on a local web dev server, so it is denied when:
 * - a native frontend is selected (native-bare, native-uniwind, native-unistyles)
 * - a desktop addon is selected (tauri, electrobun)
 * - backend is convex (runs its own dev server)
 * - runtime is workers (not a long-running local process)
 * - webDeploy or serverDeploy is docker (container-based, not local dev)
 */
export function supportsPortlessMode(input: {
  frontend: readonly string[];
  addons: readonly string[];
  backend: string;
  runtime: string;
  webDeploy: string;
  serverDeploy: string;
}): boolean {
  if (input.frontend.some((value) => NATIVE_FRONTENDS.some((frontend) => frontend === value))) {
    return false;
  }
  if (input.addons.some((value) => PORTLESS_BLOCKED_ADDONS.some((addon) => addon === value))) {
    return false;
  }
  if (input.backend === "convex") return false;
  if (input.runtime === "workers") return false;
  if (input.webDeploy === "docker") return false;
  if (input.serverDeploy === "docker") return false;
  return true;
}
