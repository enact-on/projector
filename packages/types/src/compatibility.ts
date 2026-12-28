import { desktopWebFrontends, webFrontends } from "./constants";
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
/** Monitoring and analytics addons that instrument the web app through each vendor's own SDK. */
export const TELEMETRY_ADDONS: readonly Addons[] = ["sentry", "posthog"];
/** Web frontends Sentry and PostHog wire up through their first-party framework SDKs. */
export const TELEMETRY_WEB_FRONTENDS: readonly Frontend[] = [
  "next",
  "tanstack-start",
  "tanstack-router",
  "react-router",
  "nuxt",
  "svelte",
  "solid",
  "astro",
];
/** Standalone servers Sentry instruments with its framework SDK on Bun or Node.js. */
export const SENTRY_SERVER_BACKENDS: readonly Backend[] = ["hono", "express", "fastify", "elysia"];
export const SENTRY_SERVER_RUNTIMES: readonly Runtime[] = ["bun", "node"];
/** Expo frontends OneSignal wires up through react-native-onesignal and its Expo config plugin. */
export const ONESIGNAL_NATIVE_FRONTENDS: readonly Frontend[] = [
  "native-bare",
  "native-uniwind",
  "native-unistyles",
];
/**
 * Addons that register a service worker at the site root. Browsers allow one active
 * worker per scope, so the generated apps cannot use both yet.
 */
export const ROOT_SERVICE_WORKER_ADDONS: readonly Addons[] = ["pwa", "onesignal"];
export const ROOT_SERVICE_WORKER_CONFLICT_MESSAGE =
  "`pwa` and `onesignal` cannot be used together because both register a service worker at the site root";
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

/** Expo frontends. Their generated screens cover the plugin addons that work without a browser. */
export const BETTER_AUTH_NATIVE_FRONTENDS = [
  "native-bare",
  "native-uniwind",
  "native-unistyles",
] as const satisfies readonly Frontend[];
/**
 * Frontends that can carry each plugin addon. Passkeys need browser WebAuthn, magic links would
 * hand a session to the app through an emailed deep link, and the admin screen is web-only.
 */
const BETTER_AUTH_NATIVE_CAPABLE_FRONTENDS = [
  ...BETTER_AUTH_PLUGIN_FRONTENDS,
  ...BETTER_AUTH_NATIVE_FRONTENDS,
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
/** Chat UI addons; each renders a chat page in a React web app. Only one can be selected. */
export const AI_CHAT_UI_ADDONS: readonly Addons[] = ["assistant-ui", "copilotkit"];
/** Addons that run an AI agent or chat endpoint and need GOOGLE_GENERATIVE_AI_API_KEY. */
export const AI_AGENT_ADDONS: readonly Addons[] = ["mastra", "assistant-ui", "copilotkit"];
/** React web frontends the chat UI addons render into. */
export const AI_CHAT_UI_FRONTENDS: readonly Frontend[] = [
  "next",
  "tanstack-start",
  "tanstack-router",
  "react-router",
];
/** Fullstack (backend `self`) frontends that can host Mastra in-process. */
export const MASTRA_FULLSTACK_FRONTENDS: readonly Frontend[] = ["next"];
/** Fullstack (backend `self`) frontends that can host the chat UI endpoints. */
export const AI_CHAT_UI_FULLSTACK_FRONTENDS: readonly Frontend[] = ["next", "tanstack-start"];
/** Runtimes the AI addons support on a standalone Hono server. */
export const AI_AGENT_SERVER_RUNTIMES: readonly Runtime[] = ["bun", "node"];

/** Whether the project runs a Google Gemini model through an AI agent addon. */
export function usesGoogleGenerativeAI(config: { addons?: readonly Addons[] }): boolean {
  return config.addons?.some((addon) => AI_AGENT_ADDONS.includes(addon)) ?? false;
}

/**
 * Where the AI addons run their agent and endpoints:
 * - "server": a standalone Hono server (`apps/server`).
 * - "web": in-process in the fullstack web app (`apps/web`, backend `self`).
 * - "none": no AI addon selected, or an unsupported backend.
 */
export function getAiAgentHost(config: {
  addons?: readonly Addons[];
  backend?: Backend;
}): "server" | "web" | "none" {
  if (!config.addons?.some((addon) => AI_AGENT_ADDONS.includes(addon))) return "none";
  if (config.backend === "hono") return "server";
  if (config.backend === "self") return "web";
  return "none";
}

function validateAiAgentAddon(
  addon: Addons,
  frontend: readonly Frontend[],
  backend?: Backend,
  runtime?: Runtime,
): AddonCompatibility {
  const isChatUi = AI_CHAT_UI_ADDONS.includes(addon);
  if (isChatUi && !frontend.some((value) => AI_CHAT_UI_FRONTENDS.includes(value))) {
    return {
      isCompatible: false,
      reason: `The ${addon} addon requires a React web frontend (${AI_CHAT_UI_FRONTENDS.join(", ")}).`,
    };
  }
  if (!backend) return { isCompatible: true };

  const fullstackFrontends =
    addon === "mastra" ? MASTRA_FULLSTACK_FRONTENDS : AI_CHAT_UI_FULLSTACK_FRONTENDS;
  const supported =
    addon === "mastra"
      ? "a Hono backend (Bun or Node.js runtime) or backend 'self' with Next.js"
      : "a Hono backend (Bun or Node.js runtime) or backend 'self' with Next.js or TanStack Start";

  if (backend === "hono") {
    if (runtime && !AI_AGENT_SERVER_RUNTIMES.includes(runtime)) {
      return {
        isCompatible: false,
        reason: `The ${addon} addon requires the 'bun' or 'node' runtime for a Hono backend.`,
      };
    }
    return { isCompatible: true };
  }
  if (backend === "self") {
    if (frontend.length === 0 || frontend.some((value) => fullstackFrontends.includes(value))) {
      return { isCompatible: true };
    }
  }
  return { isCompatible: false, reason: `The ${addon} addon requires ${supported}.` };
}

/**
 * The AI addons run Node.js server code (Mastra, the CopilotKit runtime) that this
 * scaffold does not adapt to Cloudflare Workers yet.
 */
export function validateAiAgentDeployCompatibility(config: {
  addons?: readonly Addons[];
  backend?: Backend;
  webDeploy?: WebDeploy;
  serverDeploy?: ServerDeploy;
}): AddonCompatibility {
  const addon = config.addons?.find((value) => AI_AGENT_ADDONS.includes(value));
  if (!addon) return { isCompatible: true };
  if (config.backend === "self" && config.webDeploy === "cloudflare") {
    return {
      isCompatible: false,
      reason: `The ${addon} addon does not support '--web-deploy cloudflare' with backend 'self' yet. Use another web deploy target or 'none'.`,
    };
  }
  if (config.backend === "hono" && config.serverDeploy === "cloudflare") {
    return {
      isCompatible: false,
      reason: `The ${addon} addon does not support '--server-deploy cloudflare' yet. Use another server deploy target or 'none'.`,
    };
  }
  return { isCompatible: true };
}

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
  vitest: [],
  playwright: [...webFrontends],
  stryker: [],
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
  sentry: [],
  posthog: [],
  onesignal: [],
  mastra: [],
  "assistant-ui": [],
  copilotkit: [],
  turnstile: [],
  recaptcha: BETTER_AUTH_PLUGIN_FRONTENDS,
  "auth-organization": BETTER_AUTH_NATIVE_CAPABLE_FRONTENDS,
  "auth-admin": BETTER_AUTH_PLUGIN_FRONTENDS,
  "auth-two-factor": BETTER_AUTH_NATIVE_CAPABLE_FRONTENDS,
  "auth-passkey": BETTER_AUTH_PLUGIN_FRONTENDS,
  "auth-magic-link": BETTER_AUTH_PLUGIN_FRONTENDS,
  "auth-email-otp": BETTER_AUTH_NATIVE_CAPABLE_FRONTENDS,
  "auth-social": BETTER_AUTH_NATIVE_CAPABLE_FRONTENDS,
  "auth-emails": BETTER_AUTH_NATIVE_CAPABLE_FRONTENDS,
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
  "env-check": [],
  commitlint: [],
  "strict-hooks": [],
  boundaries: [],
  "dependency-cruiser": [],
  knip: [],
  "anti-slop": [],
  stylelint: [],
  "example-feature": ["next"],
  "github-actions": [],
  "bundle-analyzer": [
    "tanstack-router",
    "react-router",
    "tanstack-start",
    "next",
    "nuxt",
    "svelte",
    "solid",
    "astro",
  ],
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
    TELEMETRY_ADDONS.some((value) => value === addon) &&
    !frontend.some((value) => TELEMETRY_WEB_FRONTENDS.some((web) => web === value))
  ) {
    return {
      isCompatible: false,
      reason: `The ${addon} addon requires a web frontend (${TELEMETRY_WEB_FRONTENDS.join(", ")}). Native-only projects are not supported yet.`,
    };
  }

  if (AI_AGENT_ADDONS.includes(addon)) {
    const aiResult = validateAiAgentAddon(addon, frontend, backend, runtime);
    if (!aiResult.isCompatible) return aiResult;
  }

  if (
    addon === "onesignal" &&
    !frontend.some(
      (value) =>
        TELEMETRY_WEB_FRONTENDS.some((web) => web === value) ||
        ONESIGNAL_NATIVE_FRONTENDS.some((native) => native === value),
    )
  ) {
    return {
      isCompatible: false,
      reason: `The onesignal addon requires a web frontend (${TELEMETRY_WEB_FRONTENDS.join(", ")}) or a native frontend (${ONESIGNAL_NATIVE_FRONTENDS.join(", ")}).`,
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

  if (
    addon === "recaptcha" &&
    frontend.some((value) => BETTER_AUTH_NATIVE_FRONTENDS.some((native) => native === value))
  ) {
    return {
      isCompatible: false,
      reason:
        "The recaptcha addon supports web frontends only; the server would refuse sign-ups and sign-ins from the native app, which cannot render reCAPTCHA.",
    };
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

type OrganizationFeatureConfig = {
  addons?: readonly Addons[];
  auth?: Auth;
  api?: API;
  orm?: ORM;
  database?: Database;
};

/**
 * What the project lacks for the example feature and generated resources, which are written
 * for one stack: Next.js, oRPC, Drizzle, Postgres and organizations. Options that are not
 * chosen yet pass; callers check the frontend.
 */
export function getOrganizationFeatureIssue(config: OrganizationFeatureConfig): string | undefined {
  const isOther = <T>(value: T | undefined, needed: T) => value !== undefined && value !== needed;
  const missing: string[] = [];
  if (isOther(config.auth, "better-auth") || !config.addons?.includes("auth-organization")) {
    missing.push("Better Auth with the auth-organization addon");
  }
  if (isOther(config.api, "orpc")) missing.push("oRPC");
  if (isOther(config.orm, "drizzle") || isOther(config.database, "postgres")) {
    missing.push("Drizzle with Postgres");
  }
  if (config.addons?.some((addon) => addon === "tauri" || addon === "electrobun")) {
    missing.push(
      "a project without Tauri or Electrobun (desktop builds export Next.js statically, and these pages have dynamic URLs)",
    );
  }
  return missing.length > 0 ? missing.join(", ") : undefined;
}

/** The example feature's stack; its frontend is checked with every other addon's. */
export function validateExampleFeatureCompatibility(
  config: OrganizationFeatureConfig & { dbSetup?: DatabaseSetup },
): AddonCompatibility {
  // The Aurora Data API has no connection string for the seed.
  const issue =
    getOrganizationFeatureIssue(config) ??
    (config.dbSetup === "aurora" ? "a Postgres setup other than aurora" : undefined);
  return issue === undefined
    ? { isCompatible: true }
    : { isCompatible: false, reason: `The example-feature addon needs ${issue}.` };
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

/**
 * On Cloudflare, each framework's server SDK runs inside the Worker through
 * `@sentry/cloudflare`. Astro is the exception: Alchemy deploys it with its own
 * fork of the Cloudflare adapter, which `@sentry/astro` does not detect, so the
 * SDK would set up its Node.js server init inside the Worker.
 */
export function validateSentryCompatibility(config: {
  webDeploy?: WebDeploy;
  frontend?: readonly Frontend[];
}): AddonCompatibility {
  if (config.webDeploy === "cloudflare" && config.frontend?.includes("astro")) {
    return {
      isCompatible: false,
      reason:
        "The sentry addon does not support Astro with '--web-deploy cloudflare' yet. Use another web deploy target for Astro.",
    };
  }
  return { isCompatible: true };
}

/**
 * Astro deployed to Cloudflare or Prisma has no `build` script in apps/web: Alchemy builds
 * it with the deploy adapter, so there is no client build to analyze or measure locally.
 */
export function validateBundleAnalyzerCompatibility(config: {
  frontend?: readonly Frontend[];
  webDeploy?: WebDeploy;
}): AddonCompatibility {
  if (
    config.frontend?.includes("astro") &&
    (config.webDeploy === "cloudflare" || config.webDeploy === "prisma")
  ) {
    return {
      isCompatible: false,
      reason: `The bundle-analyzer addon does not support Astro with '--web-deploy ${config.webDeploy}': Alchemy builds the site during deploy, so there is no local client build to measure.`,
    };
  }
  return { isCompatible: true };
}

/** APIs whose shared `packages/api` workspace the stryker addon mutation-tests. */
export const STRYKER_APIS = ["trpc", "orpc"] as const satisfies readonly API[];

/**
 * Stryker mutates `packages/api` and runs its Vitest suite against each mutant, so it needs the
 * vitest addon and a tRPC or oRPC API. The server and web workspaces are left out: their tests
 * need a database or a browser-like runtime that a scheduled CI job does not have.
 */
export function validateStrykerCompatibility(config: {
  addons?: readonly Addons[];
  api?: API;
}): AddonCompatibility {
  if (!config.addons?.includes("stryker")) return { isCompatible: true };
  if (!config.addons.includes("vitest")) {
    return {
      isCompatible: false,
      reason:
        "The stryker addon requires the vitest addon: Stryker runs the Vitest suite against each mutant.",
    };
  }
  if (config.api !== undefined && !STRYKER_APIS.some((api) => api === config.api)) {
    return {
      isCompatible: false,
      reason:
        "The stryker addon requires '--api trpc' or '--api orpc': it mutation-tests the shared packages/api workspace.",
    };
  }
  return { isCompatible: true };
}

/**
 * How Sentry instruments the standalone API server:
 * - "preload": an instrument file loads before the app (`node --import` / `bun --preload`)
 *   so Sentry can patch Express, Fastify and Hono on Node.js.
 * - "inline": the framework SDK initializes inside the entry file (Elysia, Hono on Bun).
 * - "cloudflare": Hono on Workers, where the middleware of `@sentry/hono/cloudflare`
 *   initializes the SDK from the Worker's `SENTRY_DSN` binding.
 * - "none": no standalone server, or a runtime/deploy the addon does not instrument yet.
 */
export type SentryServerSetup = "preload" | "inline" | "cloudflare" | "none";

/**
 * Where the SvelteKit server SDK starts:
 * - "instrumentation": `instrumentation.server.ts`, which adapter-node (Docker, Prisma)
 *   and adapter-vercel load before the app.
 * - "cloudflare": `initCloudflareSentryHandle` in `hooks.server.ts` (adapter-cloudflare).
 * - "hooks": `Sentry.init` in `hooks.server.ts`, for adapter-auto and adapter-static,
 *   which reject `instrumentation.server.ts`.
 */
export type SvelteKitSentryServerSetup = "instrumentation" | "cloudflare" | "hooks";

export function getSvelteKitSentryServerSetup(config: {
  webDeploy?: WebDeploy;
  addons?: readonly Addons[];
}): SvelteKitSentryServerSetup {
  if (config.addons?.some((addon) => addon === "electrobun" || addon === "tauri")) return "hooks";
  if (config.webDeploy === "cloudflare") return "cloudflare";
  if (
    config.webDeploy === "docker" ||
    config.webDeploy === "prisma" ||
    config.webDeploy === "vercel"
  ) {
    return "instrumentation";
  }
  return "hooks";
}

export function getSentryServerSetup(config: {
  addons?: readonly Addons[];
  backend?: Backend;
  runtime?: Runtime;
  serverDeploy?: ServerDeploy;
}): SentryServerSetup {
  const { addons = [], backend, runtime, serverDeploy } = config;
  if (!addons.includes("sentry")) return "none";
  if (backend === "hono" && runtime === "workers") return "cloudflare";
  if (!backend || !SENTRY_SERVER_BACKENDS.some((value) => value === backend)) return "none";
  if (!runtime || !SENTRY_SERVER_RUNTIMES.some((value) => value === runtime)) return "none";
  // Serverless targets import the app module directly, so no instrument file can load first.
  if (serverDeploy === "vercel" || serverDeploy === "cloudflare") return "none";
  if (backend === "elysia" || (backend === "hono" && runtime === "bun")) return "inline";
  return "preload";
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

export function supportsRuntimeBackend(runtime: Runtime | undefined, backend: Backend | undefined) {
  if (!runtime || !backend) return true;
  if (getBackendDisabledOptions(backend).some((key) => key === "runtime"))
    return runtime === "none";
  // Hono and Nitro (cloudflare-module preset) both ship Workers entries; only Hono has a Lambda handler.
  if (runtime === "workers") return backend === "hono" || backend === "nitro";
  if (runtime === "lambda") return backend === "hono";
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
