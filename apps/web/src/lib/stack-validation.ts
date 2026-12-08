import {
  getBackendDisabledOptions,
  SERVER_BACKENDS,
  supportsPortlessMode,
  supportsRuntimeBackend,
  supportsRuntimeDatabase,
  supportsDatabaseSetupRuntime,
  supportsServerDeployRuntime,
  supportsCloudflareEmailDeploy,
  NATIVE_FRONTENDS,
  PORTLESS_BLOCKED_ADDONS,
  getPaymentsCapabilityIssue,
} from "@better-t-stack/types";
import { ProjectNameSchema } from "@better-t-stack/types";
import {
  allowedApisForFrontends,
  supportsClerkFrontend,
  supportsClerkBackend,
  supportsConvexBetterAuth,
  isFrontendAllowedWithBackend,
  validateAddonCompatibility,
  validateBundleAnalyzerCompatibility,
  validateSentryCompatibility,
  validateTurnstileCompatibility,
  ROOT_SERVICE_WORKER_ADDONS,
  validateAiAgentDeployCompatibility,
  AI_AGENT_ADDONS,
  validateBetterAuthPluginDatabase,
  isBetterAuthPluginAddon,
  CAPTCHA_ADDONS,
  supportsPrismaWebDeploy,
  hasCloudflareNextPostgresConflict,
  getDesktopDeployConflict,
  TRPC_INCOMPATIBLE_FRONTENDS,
  CONVEX_AI_INCOMPATIBLE_FRONTENDS,
  isExampleAIAllowed,
  isExampleTodoAllowed,
  supportsOrmDatabase,
  supportsDatabaseSetup,
  getDatabaseSetupDatabases,
  validateI18nCompatibility,
  getI18nRoutingSupport,
  isProviderAddon,
  isProviderAddonAvailable,
  PROVIDER_ADDON_META,
  type ProviderAddonProvider,
} from "@better-t-stack/types";

import {
  DEFAULT_I18N_OPTIONS,
  DEFAULT_STACK,
  type StackState,
  TECH_OPTIONS,
  isStackOption,
} from "@/lib/constant";
import { getI18nConfigFromStack } from "@/lib/stack-i18n";
import { CATEGORY_ORDER } from "@/lib/stack-utils";

import {
  getStackBackend,
  getStackFrontends,
  getSelfBackendFrontend,
  isSelfHostedFullstackBackend,
} from "./stack-model";

export function validateProjectName(name: string): string | undefined {
  const basename = name.split(/[\\/]/).filter(Boolean).at(-1) || "";
  const result = ProjectNameSchema.safeParse(basename);
  return result.success ? undefined : result.error.issues[0]?.message;
}

const clerkBackendRequirementMessage =
  "Clerk requires Convex, Hono, Express, Fastify, Elysia, Nitro, or Next.js/TanStack Start fullstack backend";
const clerkFrontendRequirementMessage =
  "Clerk requires React Router, TanStack Router, TanStack Start, Next.js, or React Native";
const convexBetterAuthFrontendRequirementMessage =
  "Better-Auth with Convex requires React Router, TanStack Router, TanStack Start, Next.js, or React Native";

const isClerkFrontendSelectionCompatible = (
  web: StackState["webFrontend"],
  native: StackState["nativeFrontend"],
) => supportsClerkFrontend([...web, ...native]);

const isConvexBetterAuthFrontendSelectionCompatible = (
  web: StackState["webFrontend"],
  native: StackState["nativeFrontend"],
) =>
  supportsConvexBetterAuth([...web, ...native]) &&
  [...web, ...native].every((frontend) =>
    isFrontendAllowedWithBackend(frontend, "convex", "better-auth"),
  );

const getCloudflareNextIssue = (stack: StackState) =>
  hasCloudflareNextPostgresConflict({ ...stack, frontend: stack.webFrontend })
    ? "This Prisma PostgreSQL setup with Next.js is temporarily unavailable on Cloudflare"
    : null;

const getDockerDesktopConflict = (
  addons: StackState["addons"],
  frontend: StackState["webFrontend"],
  backend: StackState["backend"],
  auth: StackState["auth"],
) => getDesktopDeployConflict("docker", addons, frontend, getStackBackend(backend), auth);

const getPrismaDesktopConflict = (
  addons: StackState["addons"],
  frontend: StackState["webFrontend"],
) => getDesktopDeployConflict("prisma", addons, frontend);

const getPortlessDisabledReason = (stack: StackState): string | null => {
  const isPortlessSupported = supportsPortlessMode({
    frontend: getStackFrontends(stack),
    addons: stack.addons,
    backend: getStackBackend(stack.backend),
    runtime: stack.runtime,
    webDeploy: stack.webDeploy,
    serverDeploy: stack.serverDeploy,
  });

  if (isPortlessSupported) {
    return null;
  }

  const nativeFrontend = [...stack.webFrontend, ...stack.nativeFrontend].find((frontend) =>
    NATIVE_FRONTENDS.some((native) => native === frontend),
  );
  if (nativeFrontend) {
    return "Portless mode is not compatible with native frontends";
  }

  const blockedAddon = stack.addons.find((addon) =>
    PORTLESS_BLOCKED_ADDONS.some((blocked) => blocked === addon),
  );
  if (blockedAddon) {
    const addonName =
      TECH_OPTIONS.addons.find((option) => option.id === blockedAddon)?.name ?? blockedAddon;
    return `Portless mode is not compatible with the ${addonName} addon`;
  }

  if (getStackBackend(stack.backend) === "convex") {
    return "Portless mode is not compatible with the Convex backend";
  }

  if (stack.runtime === "workers") {
    return "Portless mode is not compatible with the Workers runtime";
  }

  return "Portless mode is not compatible with Docker deployment";
};

const AWS_WEB_FRONTENDS = [
  "tanstack-router",
  "react-router",
  "tanstack-start",
  "next",
  "nuxt",
  "svelte",
  "solid",
  "astro",
] as const;

const supportsAwsWebDeploy = (frontends: StackState["webFrontend"]) =>
  frontends.some((frontend) => AWS_WEB_FRONTENDS.some((value) => value === frontend));

const PROVIDER_ADDON_REQUIREMENTS = {
  cloudflare: "Cloudflare web or server deployment",
  aws: "AWS server deployment",
  fly: "Fly server deployment",
  railway: "Railway server deployment",
  neon: "Neon server deployment",
  prisma: "Prisma server deployment or a Prisma Postgres database setup",
} satisfies Record<ProviderAddonProvider, string>;

function getAddonIssue(stack: StackState, addon: StackState["addons"][number]) {
  const result = validateAddonCompatibility(
    addon,
    getStackFrontends(stack),
    stack.auth,
    getStackBackend(stack.backend),
  );
  if (!result.isCompatible) return result.reason ?? "Incompatible addon";

  if (
    addon === "commitlint" &&
    !stack.addons.includes("husky") &&
    !stack.addons.includes("lefthook")
  ) {
    return "commitlint runs from a commit-msg hook: select Husky or Lefthook first";
  }

  if (addon === "bundle-analyzer") {
    const deployResult = validateBundleAnalyzerCompatibility({
      frontend: getStackFrontends(stack),
      webDeploy: stack.webDeploy,
    });
    if (!deployResult.isCompatible) return deployResult.reason ?? "Incompatible addon";
  }

  if (
    ROOT_SERVICE_WORKER_ADDONS.includes(addon) &&
    ROOT_SERVICE_WORKER_ADDONS.every((value) => stack.addons.includes(value))
  ) {
    return "PWA and OneSignal cannot be used together because both register a service worker at the site root";
  }

  if (addon === "sentry") {
    const deployResult = validateSentryCompatibility({
      webDeploy: stack.webDeploy,
      frontend: getStackFrontends(stack),
    });
    if (!deployResult.isCompatible) return deployResult.reason ?? "Incompatible addon";
  }

  if (AI_AGENT_ADDONS.includes(addon)) {
    const runtimeResult = validateAddonCompatibility(
      addon,
      getStackFrontends(stack),
      stack.auth,
      getStackBackend(stack.backend),
      stack.runtime,
    );
    if (!runtimeResult.isCompatible) return runtimeResult.reason ?? "Incompatible addon";
    const deployResult = validateAiAgentDeployCompatibility({
      addons: [addon],
      backend: getStackBackend(stack.backend),
      webDeploy: stack.webDeploy,
      serverDeploy: stack.serverDeploy,
    });
    if (!deployResult.isCompatible) return deployResult.reason ?? "Incompatible addon";
  }

  if (addon === "turnstile") {
    const deployResult = validateTurnstileCompatibility({
      webDeploy: stack.webDeploy,
      serverDeploy: stack.serverDeploy,
      backend: getStackBackend(stack.backend),
    });
    if (!deployResult.isCompatible) return deployResult.reason ?? "Incompatible addon";
  }

  if (isBetterAuthPluginAddon(addon)) {
    const databaseResult = validateBetterAuthPluginDatabase(addon, {
      database: stack.database,
      orm: stack.orm,
    });
    if (!databaseResult.isCompatible) return databaseResult.reason ?? "Incompatible addon";
  }

  const captchaAddons: readonly string[] = CAPTCHA_ADDONS;
  if (
    captchaAddons.includes(addon) &&
    stack.addons.some((selected) => selected !== addon && captchaAddons.includes(selected))
  ) {
    return "Choose one CAPTCHA addon";
  }

  if (
    isProviderAddon(addon) &&
    !isProviderAddonAvailable(addon, {
      webDeploy: stack.webDeploy,
      serverDeploy: stack.serverDeploy,
      dbSetup: stack.dbSetup,
    })
  ) {
    return `${PROVIDER_ADDON_META[addon].label} requires ${PROVIDER_ADDON_REQUIREMENTS[PROVIDER_ADDON_META[addon].provider]}`;
  }

  return null;
}

export const getCategoryDisplayName = (categoryKey: string): string => {
  const result = categoryKey.replace(/([A-Z])/g, " $1");
  return result.charAt(0).toUpperCase() + result.slice(1);
};

interface CompatibilityResult {
  adjustedStack: StackState | null;
  notes: Record<string, { notes: string[]; hasIssue: boolean }>;
  changes: Array<{ category: string; message: string }>;
}

export const analyzeStackCompatibility = (stack: StackState): CompatibilityResult => {
  if (stack.yolo === "true") {
    return {
      adjustedStack: null,
      notes: {},
      changes: [],
    };
  }

  const nextStack = { ...stack };
  let changed = false;
  const notes: CompatibilityResult["notes"] = {};
  const changes: Array<{ category: string; message: string }> = [];

  for (const cat of CATEGORY_ORDER) {
    notes[cat] = { notes: [], hasIssue: false };
  }

  for (const key of getBackendDisabledOptions(getStackBackend(nextStack.backend))) {
    if (nextStack[key] === "none") continue;
    nextStack[key] = "none";
    changed = true;
    changes.push({
      category: "backend",
      message: `${getCategoryDisplayName(key)} set to 'none' (managed by ${nextStack.backend})`,
    });
  }

  if (nextStack.backend === "convex") {
    if (
      !nextStack.webFrontend.every((frontend) => isFrontendAllowedWithBackend(frontend, "convex"))
    ) {
      nextStack.webFrontend = nextStack.webFrontend.filter((frontend) =>
        isFrontendAllowedWithBackend(frontend, "convex"),
      );
      if (nextStack.webFrontend.length === 0) nextStack.webFrontend = ["none"];
      changed = true;
      changes.push({ category: "backend", message: "Removed incompatible Convex frontends" });
    }

    if (nextStack.auth === "better-auth") {
      if (
        !isConvexBetterAuthFrontendSelectionCompatible(
          nextStack.webFrontend,
          nextStack.nativeFrontend,
        )
      ) {
        nextStack.auth = "none";
        changed = true;
        changes.push({
          category: "auth",
          message: "Auth set to 'None' (Better-Auth with Convex requires compatible frontend)",
        });
      }
    }
  }

  if (nextStack.backend === "none") {
    if (
      nextStack.examples.length > 0 &&
      !(nextStack.examples.length === 1 && nextStack.examples[0] === "none")
    ) {
      nextStack.examples = ["none"];
      changed = true;
      changes.push({ category: "backend", message: "Examples cleared (no backend)" });
    }
  }

  if (isSelfHostedFullstackBackend(nextStack.backend)) {
    const frontend = getSelfBackendFrontend(nextStack.backend);
    if (frontend && !nextStack.webFrontend.includes(frontend)) {
      nextStack.webFrontend = [frontend];
      changed = true;
      changes.push({
        category: "backend",
        message: `Frontend set to '${frontend}' (required for fullstack backend)`,
      });
    }
  }

  if (
    nextStack.runtime === "workers" &&
    getStackBackend(nextStack.backend) !== "nitro" &&
    !supportsRuntimeBackend(nextStack.runtime, getStackBackend(nextStack.backend))
  ) {
    nextStack.backend = "hono";
    changed = true;
    changes.push({ category: "runtime", message: "Backend set to 'Hono' (required for Workers)" });
  }

  if (nextStack.runtime === "workers" && nextStack.serverDeploy === "none") {
    nextStack.serverDeploy = "cloudflare";
    changed = true;
    changes.push({
      category: "runtime",
      message: "Server deploy set to 'Cloudflare' (required for Workers)",
    });
  }

  if (
    nextStack.runtime === "lambda" &&
    !supportsRuntimeBackend(nextStack.runtime, getStackBackend(nextStack.backend))
  ) {
    nextStack.backend = "hono";
    changed = true;
    changes.push({ category: "runtime", message: "Backend set to 'Hono' (required for Lambda)" });
  }

  if (nextStack.runtime === "lambda" && nextStack.serverDeploy !== "aws") {
    nextStack.serverDeploy = "aws";
    changed = true;
    changes.push({
      category: "runtime",
      message: "Server deploy set to 'AWS' (required for Lambda)",
    });
  }

  if (!supportsRuntimeDatabase(nextStack.runtime, nextStack.database)) {
    nextStack.database = "sqlite";
    nextStack.orm = "drizzle";
    nextStack.dbSetup = "d1";
    changed = true;
    changes.push({
      category: "runtime",
      message: "Database changed to SQLite with D1 (MongoDB incompatible with Workers)",
    });
  }

  if (
    nextStack.runtime === "none" &&
    !supportsRuntimeBackend(nextStack.runtime, getStackBackend(nextStack.backend))
  ) {
    nextStack.runtime = DEFAULT_STACK.runtime;
    changed = true;
    changes.push({
      category: "runtime",
      message: `Runtime set to '${DEFAULT_STACK.runtime}' (required for this backend)`,
    });
  }

  if (nextStack.backend !== "convex" && nextStack.backend !== "none") {
    if (nextStack.database === "none") {
      if (nextStack.orm !== "none") {
        nextStack.orm = "none";
        changed = true;
        changes.push({ category: "database", message: "ORM set to 'None' (no database selected)" });
      }
      if (nextStack.dbSetup !== "none") {
        nextStack.dbSetup = "none";
        changed = true;
        changes.push({
          category: "database",
          message: "DB Setup set to 'None' (no database selected)",
        });
      }
    }

    if (nextStack.database === "mongodb") {
      if (!supportsOrmDatabase(nextStack.orm, nextStack.database)) {
        nextStack.orm = "prisma";
        changed = true;
        changes.push({
          category: "database",
          message: "ORM set to 'Prisma' (required for MongoDB)",
        });
      }
      if (!supportsDatabaseSetup(nextStack.dbSetup, nextStack.database)) {
        nextStack.dbSetup = "none";
        changed = true;
        changes.push({
          category: "database",
          message: "DB Setup set to 'None' (incompatible with MongoDB)",
        });
      }
    }

    if (supportsOrmDatabase("drizzle", nextStack.database)) {
      if (nextStack.orm === "none") {
        nextStack.orm = "drizzle";
        changed = true;
        changes.push({
          category: "database",
          message: "ORM set to 'Drizzle' (required for database)",
        });
      }
      if (nextStack.orm === "mongoose") {
        nextStack.orm = "drizzle";
        changed = true;
        changes.push({
          category: "database",
          message: "ORM set to 'Drizzle' (Mongoose only works with MongoDB)",
        });
      }
    }

    if (nextStack.orm !== "none" && nextStack.database === "none") {
      if (nextStack.orm === "mongoose") {
        nextStack.database = "mongodb";
        changed = true;
        changes.push({
          category: "orm",
          message: "Database set to 'MongoDB' (required for Mongoose)",
        });
      } else {
        nextStack.database = "sqlite";
        changed = true;
        changes.push({ category: "orm", message: "Database set to 'SQLite' (required for ORM)" });
      }
    }

    if (
      nextStack.dbSetup !== "docker" &&
      !supportsDatabaseSetup(nextStack.dbSetup, nextStack.database)
    ) {
      const database = getDatabaseSetupDatabases(nextStack.dbSetup)[0];
      if (database) {
        nextStack.database = database;
        changed = true;
        changes.push({
          category: "dbSetup",
          message: `Database set to '${database}' (required for ${nextStack.dbSetup})`,
        });
      }
    }
    if (nextStack.dbSetup === "d1") {
      if (isSelfHostedFullstackBackend(nextStack.backend)) {
        if (nextStack.webDeploy !== "cloudflare") {
          nextStack.webDeploy = "cloudflare";
          changed = true;
          changes.push({
            category: "dbSetup",
            message: "Web deploy set to 'Cloudflare' (required for D1 with fullstack backend)",
          });
        }
      } else {
        if (nextStack.runtime !== "workers") {
          nextStack.runtime = "workers";
          changed = true;
          changes.push({
            category: "dbSetup",
            message: "Runtime set to 'Workers' (required for D1)",
          });
        }
        if (!["hono", "nitro"].includes(getStackBackend(nextStack.backend))) {
          nextStack.backend = "hono";
          changed = true;
          changes.push({
            category: "dbSetup",
            message: "Backend set to 'Hono' (required for D1)",
          });
        }
        if (nextStack.serverDeploy !== "cloudflare") {
          nextStack.serverDeploy = "cloudflare";
          changed = true;
          changes.push({
            category: "dbSetup",
            message: "Server deploy set to 'Cloudflare' (required for D1 with Workers)",
          });
        }
      }
    }
    if (nextStack.dbSetup === "docker") {
      if (!supportsDatabaseSetup(nextStack.dbSetup, nextStack.database)) {
        nextStack.dbSetup = "none";
        changed = true;
        changes.push({
          category: "dbSetup",
          message: "DB Setup set to 'None' (SQLite doesn't need Docker)",
        });
      }
      if (
        !supportsDatabaseSetupRuntime(
          "docker",
          nextStack.runtime,
          getStackBackend(nextStack.backend),
        )
      ) {
        nextStack.dbSetup = "d1";
        changed = true;
        changes.push({
          category: "dbSetup",
          message: "DB Setup set to 'D1' (Docker incompatible with Workers)",
        });
      }
    }
    if (nextStack.dbSetup === "aurora") {
      const hasAwsTarget = isSelfHostedFullstackBackend(nextStack.backend)
        ? nextStack.webDeploy === "aws"
        : nextStack.serverDeploy === "aws";
      if (!hasAwsTarget) {
        nextStack.dbSetup = "none";
        changed = true;
        changes.push({
          category: "dbSetup",
          message: "DB Setup set to 'None' (Aurora requires AWS deployment)",
        });
      } else if (
        !supportsDatabaseSetupRuntime(
          "aurora",
          nextStack.runtime,
          getStackBackend(nextStack.backend),
        )
      ) {
        nextStack.dbSetup = "none";
        changed = true;
        changes.push({
          category: "dbSetup",
          message: "DB Setup set to 'None' (Aurora is not compatible with Lambda or Workers)",
        });
      }
    }
  }

  if (nextStack.backend !== "convex" && nextStack.backend !== "none") {
    const needsOrpc = !allowedApisForFrontends(nextStack.webFrontend).includes("trpc");
    if (needsOrpc && nextStack.api === "trpc") {
      nextStack.api = "orpc";
      changed = true;
      changes.push({ category: "api", message: "API set to 'oRPC' (required for this frontend)" });
    }
  }

  if (nextStack.auth === "clerk") {
    if (!supportsClerkBackend(getStackBackend(nextStack.backend), nextStack.webFrontend)) {
      nextStack.auth = "none";
      changed = true;
      changes.push({
        category: "auth",
        message: `Auth set to 'None' (${clerkBackendRequirementMessage})`,
      });
    } else if (
      !isClerkFrontendSelectionCompatible(nextStack.webFrontend, nextStack.nativeFrontend)
    ) {
      nextStack.auth = "none";
      changed = true;
      changes.push({
        category: "auth",
        message: `Auth set to 'None' (${clerkFrontendRequirementMessage})`,
      });
    }
  }

  if (nextStack.payments !== "none" && nextStack.payments !== undefined) {
    const issue = getPaymentsCapabilityIssue(nextStack.payments, {
      auth: nextStack.auth,
      backend: getStackBackend(nextStack.backend),
      frontend: [...nextStack.webFrontend, ...nextStack.nativeFrontend],
    });
    if (issue) {
      nextStack.payments = "none";
      changed = true;
      changes.push({ category: "payments", message: `Payments set to 'None' (${issue})` });
    }
  }

  if (nextStack.i18n !== "none") {
    const i18nConfig = getI18nConfigFromStack(nextStack);
    const compatibility = validateI18nCompatibility(nextStack.i18n, i18nConfig);
    if (!compatibility.isCompatible) {
      nextStack.i18n = "none";
      nextStack.i18nOptions = undefined;
      changed = true;
      changes.push({
        category: "i18n",
        message: `i18n set to 'None' (${compatibility.reason})`,
      });
    } else {
      const options = nextStack.i18nOptions ?? DEFAULT_I18N_OPTIONS;
      const strategy = options.routing?.strategy ?? "cookie";
      const routingSupport = getI18nRoutingSupport(strategy, i18nConfig, nextStack.i18n);
      if (!routingSupport.isSupported) {
        nextStack.i18nOptions = {
          ...options,
          routing: {
            ...DEFAULT_I18N_OPTIONS.routing,
            ...options.routing,
            strategy: "cookie",
            domains: undefined,
          },
        };
        changed = true;
        changes.push({
          category: "i18n",
          message: `i18n routing set to 'cookie' (${routingSupport.reason})`,
        });
      }
      if (compatibility.warnings.length > 0) {
        notes.i18n = { notes: [...compatibility.warnings], hasIssue: true };
      }
    }
  }

  const incompatibleAddons = nextStack.addons.flatMap((addon) => {
    const issue = getAddonIssue(nextStack, addon);
    return issue ? [{ addon, issue }] : [];
  });
  if (incompatibleAddons.length) {
    nextStack.addons = nextStack.addons.filter(
      (addon) => !incompatibleAddons.some((entry) => entry.addon === addon),
    );
    if (!nextStack.addons.length) nextStack.addons = ["none"];
    changed = true;
    changes.push(
      ...incompatibleAddons.map(({ addon, issue }) => ({
        category: "addons",
        message: `${addon} removed (${issue})`,
      })),
    );
  }

  if (nextStack.examples.includes("todo") && nextStack.backend !== "convex") {
    const needsRemoval = !isExampleTodoAllowed(
      getStackBackend(nextStack.backend),
      nextStack.database,
      nextStack.api,
    );
    if (needsRemoval) {
      const reason = nextStack.database === "none" ? "requires database" : "requires API layer";
      nextStack.examples = nextStack.examples.filter((e) => e !== "todo");
      if (nextStack.examples.length === 0) nextStack.examples = ["none"];
      changed = true;
      changes.push({ category: "examples", message: `Todo removed (${reason})` });
    }
  }

  if (nextStack.examples.includes("ai")) {
    if (!isExampleAIAllowed(undefined, nextStack.webFrontend)) {
      nextStack.examples = nextStack.examples.filter((e) => e !== "ai");
      if (nextStack.examples.length === 0) nextStack.examples = ["none"];
      changed = true;
      changes.push({
        category: "examples",
        message: "AI removed (not compatible with Solid or Astro frontend)",
      });
    }
    if (nextStack.backend === "convex") {
      const hasIncompatibleFrontend = nextStack.webFrontend.some((f) =>
        CONVEX_AI_INCOMPATIBLE_FRONTENDS.some((value) => value === f),
      );
      if (hasIncompatibleFrontend) {
        nextStack.examples = nextStack.examples.filter((e) => e !== "ai");
        if (nextStack.examples.length === 0) nextStack.examples = ["none"];
        changed = true;
        changes.push({
          category: "examples",
          message: "AI removed (Convex AI only supports React-based frontends)",
        });
      }
    }
  }

  if (nextStack.webDeploy !== "none" && !nextStack.webFrontend.some((f) => f !== "none")) {
    nextStack.webDeploy = "none";
    changed = true;
    changes.push({ category: "webDeploy", message: "Web deploy set to 'None' (no web frontend)" });
  }

  if (nextStack.webDeploy === "docker") {
    const dockerDesktopConflict = getDockerDesktopConflict(
      nextStack.addons,
      nextStack.webFrontend,
      nextStack.backend,
      nextStack.auth,
    );

    if (dockerDesktopConflict) {
      nextStack.webDeploy = "none";
      changed = true;
      changes.push({
        category: "webDeploy",
        message: `Web deploy set to 'None' (${dockerDesktopConflict.selectedDesktopAddons.join(" and ")} requires a static ${dockerDesktopConflict.affectedFrontend} build)`,
      });
    }
  }

  if (nextStack.webDeploy === "prisma" && !supportsPrismaWebDeploy(nextStack.webFrontend)) {
    nextStack.webDeploy = "none";
    changed = true;
    changes.push({
      category: "webDeploy",
      message: "Web deploy set to 'None' (Prisma requires a supported web frontend)",
    });
  }

  if (nextStack.webDeploy === "prisma") {
    const prismaDesktopConflict = getPrismaDesktopConflict(nextStack.addons, nextStack.webFrontend);
    if (prismaDesktopConflict) {
      nextStack.webDeploy = "none";
      changed = true;
      changes.push({
        category: "webDeploy",
        message: `Web deploy set to 'None' (${prismaDesktopConflict.selectedDesktopAddons.join(" and ")} requires a static ${prismaDesktopConflict.affectedFrontend} build)`,
      });
    }
  }

  if (nextStack.webDeploy === "aws" && !supportsAwsWebDeploy(nextStack.webFrontend)) {
    nextStack.webDeploy = "none";
    changed = true;
    changes.push({
      category: "webDeploy",
      message: "Web deploy set to 'None' (AWS requires a supported web frontend)",
    });
  }

  const cloudflareNextIssue = getCloudflareNextIssue(nextStack);
  if (cloudflareNextIssue) {
    nextStack.webDeploy = "none";
    changed = true;
    changes.push({
      category: "webDeploy",
      message: `Web deploy set to 'None' (${cloudflareNextIssue})`,
    });
  }

  if (nextStack.serverDeploy === "cloudflare") {
    if (
      nextStack.runtime !== "workers" ||
      !["hono", "nitro"].includes(getStackBackend(nextStack.backend))
    ) {
      nextStack.serverDeploy = "none";
      changed = true;
      changes.push({
        category: "serverDeploy",
        message: "Server deploy set to 'None' (Cloudflare requires Workers + Hono or Nitro)",
      });
    }
  }

  if (nextStack.serverDeploy === "aws") {
    const backend = getStackBackend(nextStack.backend);
    if (backend !== "none" && !SERVER_BACKENDS.includes(backend)) {
      nextStack.serverDeploy = "none";
      changed = true;
      changes.push({
        category: "serverDeploy",
        message: "Server deploy set to 'None' (AWS requires Hono, Express, Fastify, or Elysia)",
      });
    }
  }

  if (!supportsServerDeployRuntime(nextStack.serverDeploy, nextStack.runtime)) {
    nextStack.serverDeploy = nextStack.runtime === "workers" ? "cloudflare" : "none";
    changed = true;
    changes.push({
      category: "serverDeploy",
      message: `Server deploy set to '${nextStack.serverDeploy}' (required for ${nextStack.runtime})`,
    });
  }

  if (
    nextStack.emailDeploy === "cloudflare" &&
    !supportsCloudflareEmailDeploy(
      getStackBackend(nextStack.backend),
      nextStack.webDeploy,
      nextStack.serverDeploy,
    )
  ) {
    nextStack.emailDeploy = "none";
    changed = true;
    changes.push({
      category: "emailDeploy",
      message:
        "Email deploy set to 'None' (Cloudflare Email Sending requires a Cloudflare Workers deployment)",
    });
  }

  if (nextStack.portless === "true" && getPortlessDisabledReason(nextStack)) {
    nextStack.portless = "false";
    changed = true;
    changes.push({
      category: "portless",
      message: "Portless mode set to 'false' (incompatible with the selected stack)",
    });
  }

  return {
    adjustedStack: changed ? nextStack : null,
    notes,
    changes,
  };
};

// Gate upstream choices; dependent choices can remain enabled when selection will repair them.
export const getDisabledReason = (
  currentStack: StackState,
  category: keyof typeof TECH_OPTIONS,
  optionId: string,
): string | null => {
  if (currentStack.backend === "convex") {
    if (
      getBackendDisabledOptions("convex").some((key) => key === category) &&
      optionId !== "none"
    ) {
      return `Convex provides its own ${getCategoryDisplayName(category).toLowerCase()}`;
    }
    if (category === "auth" && optionId === "better-auth") {
      if (
        !isConvexBetterAuthFrontendSelectionCompatible(
          currentStack.webFrontend,
          currentStack.nativeFrontend,
        )
      ) {
        return convexBetterAuthFrontendRequirementMessage;
      }
    }
    if (
      category === "webFrontend" &&
      isStackOption("webFrontend", optionId) &&
      !isFrontendAllowedWithBackend(optionId, "convex")
    ) {
      return `${optionId.charAt(0).toUpperCase() + optionId.slice(1)} is not compatible with Convex`;
    }
    if (category === "examples" && optionId === "ai") {
      const hasIncompatibleFrontend = currentStack.webFrontend.some((f) =>
        CONVEX_AI_INCOMPATIBLE_FRONTENDS.some((value) => value === f),
      );
      if (hasIncompatibleFrontend) {
        const frontendName = currentStack.webFrontend.find((f) =>
          CONVEX_AI_INCOMPATIBLE_FRONTENDS.some((value) => value === f),
        );
        return `Convex AI example only supports React-based frontends (not ${frontendName})`;
      }
    }
  }

  if (
    currentStack.backend === "none" &&
    optionId !== "none" &&
    (category === "examples" || getBackendDisabledOptions("none").some((key) => key === category))
  ) {
    return "No backend selected";
  }

  const fullstackFrontend = getSelfBackendFrontend(currentStack.backend);
  if (fullstackFrontend) {
    const name =
      TECH_OPTIONS.webFrontend.find((option) => option.id === fullstackFrontend)?.name ??
      fullstackFrontend;
    if (category === "runtime" && optionId !== "none")
      return `${name} fullstack uses built-in server routes`;
    if (
      category === "webFrontend" &&
      isStackOption("webFrontend", optionId) &&
      optionId !== fullstackFrontend
    )
      return `${name} fullstack requires ${name} frontend`;
    if (category === "serverDeploy" && optionId !== "none")
      return "Fullstack uses frontend deployment";
    if (
      category === "api" &&
      optionId === "trpc" &&
      !allowedApisForFrontends([fullstackFrontend]).includes("trpc")
    )
      return `tRPC is not compatible with ${name} (use oRPC)`;
  }

  if (category === "backend" && isStackOption("backend", optionId)) {
    const requiredFrontend = getSelfBackendFrontend(optionId);
    if (requiredFrontend && !currentStack.webFrontend.includes(requiredFrontend)) {
      const name =
        TECH_OPTIONS.webFrontend.find((option) => option.id === requiredFrontend)?.name ??
        requiredFrontend;
      return `Requires ${name} frontend`;
    }
    if (
      optionId === "convex" &&
      !currentStack.webFrontend.every((frontend) =>
        isFrontendAllowedWithBackend(frontend, "convex"),
      )
    ) {
      const incompatible = currentStack.webFrontend.includes("solid") ? "Solid" : "Astro";
      return `Convex is not compatible with ${incompatible}`;
    }
    if (
      currentStack.runtime === "workers" &&
      optionId !== "none" &&
      optionId !== "nitro" &&
      !supportsRuntimeBackend(currentStack.runtime, getStackBackend(optionId))
    ) {
      return "Workers runtime only works with Hono or Nitro";
    }
  }

  if (category === "runtime") {
    if (
      optionId === "workers" &&
      getStackBackend(currentStack.backend) !== "nitro" &&
      !supportsRuntimeBackend(optionId, getStackBackend(currentStack.backend))
    ) {
      return "Workers requires Hono or Nitro backend";
    }
    if (
      optionId === "lambda" &&
      !supportsRuntimeBackend(optionId, getStackBackend(currentStack.backend))
    ) {
      return "Lambda requires Hono backend";
    }
    if (optionId === "none") {
      if (!supportsRuntimeBackend(optionId, getStackBackend(currentStack.backend))) {
        return "Runtime 'None' only for Convex or fullstack backends";
      }
    }
  }

  if (category === "database" && isStackOption("database", optionId)) {
    if (!supportsRuntimeDatabase(currentStack.runtime, optionId)) {
      return "MongoDB is not compatible with Workers runtime";
    }
  }

  if (
    category === "orm" &&
    isStackOption("orm", optionId) &&
    (!supportsOrmDatabase(optionId, currentStack.database) ||
      (optionId === "mongoose" && !supportsRuntimeDatabase(currentStack.runtime, "mongodb")))
  ) {
    if (currentStack.database === "none" && optionId !== "none") {
      return "Select a database first";
    }
    if (optionId === "mongoose") {
      if (currentStack.runtime === "workers") {
        return "Mongoose requires MongoDB, which is incompatible with Workers";
      }
      if (currentStack.database !== "mongodb") {
        return "Mongoose only works with MongoDB";
      }
    }
    if (optionId === "drizzle" && currentStack.database === "mongodb") {
      return "Drizzle does not support MongoDB";
    }
    if (optionId === "none" && currentStack.database !== "none") {
      return "Database requires an ORM";
    }
    return `${optionId} does not support ${currentStack.database}`;
  }

  if (category === "dbSetup" && isStackOption("dbSetup", optionId) && optionId !== "none") {
    if (currentStack.database === "none") {
      return "Select a database first";
    }

    if (!supportsDatabaseSetup(optionId, currentStack.database)) {
      const names = getDatabaseSetupDatabases(optionId).join(" or ");
      return `${TECH_OPTIONS.dbSetup.find((option) => option.id === optionId)?.name ?? optionId} requires ${names || "a compatible database"}`;
    }
    if (optionId === "aurora") {
      const hasAwsTarget = isSelfHostedFullstackBackend(currentStack.backend)
        ? currentStack.webDeploy === "aws"
        : currentStack.serverDeploy === "aws";
      if (!hasAwsTarget) {
        return "Aurora requires AWS deployment";
      }
    }
    if (
      !supportsDatabaseSetupRuntime(
        optionId,
        currentStack.runtime,
        getStackBackend(currentStack.backend),
      )
    ) {
      if (optionId === "d1") {
        return "D1 requires Cloudflare Workers runtime or a self fullstack backend";
      }
      if (optionId === "aurora") {
        return "Aurora requires the Bun or Node.js runtime";
      }
      return "Docker is incompatible with Workers";
    }
  }

  if (category === "api" && optionId === "trpc") {
    const needsOrpc = !allowedApisForFrontends(currentStack.webFrontend).includes("trpc");
    if (needsOrpc) {
      const frontendName = currentStack.webFrontend.find((f) =>
        TRPC_INCOMPATIBLE_FRONTENDS.some((value) => value === f),
      );
      return `${frontendName} requires oRPC, not tRPC`;
    }
  }

  if (category === "auth") {
    if (optionId === "clerk") {
      if (!supportsClerkBackend(getStackBackend(currentStack.backend), currentStack.webFrontend)) {
        return clerkBackendRequirementMessage;
      }
      if (
        !isClerkFrontendSelectionCompatible(currentStack.webFrontend, currentStack.nativeFrontend)
      ) {
        return clerkFrontendRequirementMessage;
      }
    }
  }

  if (category === "payments" && isStackOption("payments", optionId)) {
    const issue = getPaymentsCapabilityIssue(optionId, {
      auth: currentStack.auth,
      backend: getStackBackend(currentStack.backend),
      frontend: [...currentStack.webFrontend, ...currentStack.nativeFrontend],
    });
    if (issue) return issue;
  }

  if (category === "i18n" && isStackOption("i18n", optionId) && optionId !== "none") {
    const compatibility = validateI18nCompatibility(optionId, getI18nConfigFromStack(currentStack));
    if (!compatibility.isCompatible) return compatibility.reason;
  }

  if (category === "addons" && isStackOption("addons", optionId)) {
    const issue = getAddonIssue(currentStack, optionId);
    if (issue) return issue;
    if (
      currentStack.webDeploy === "prisma" &&
      getPrismaDesktopConflict([optionId], currentStack.webFrontend)
    ) {
      return `${optionId} requires a static web build, but Prisma requires an executable server artifact`;
    }
  }

  if (category === "examples") {
    if (
      optionId === "todo" &&
      !isExampleTodoAllowed(
        getStackBackend(currentStack.backend),
        currentStack.database,
        currentStack.api,
      )
    ) {
      if (currentStack.database === "none") {
        return "Todo example requires a database";
      }
      if (currentStack.api === "none") {
        return "Todo example requires an API layer (tRPC or oRPC)";
      }
    }
    if (optionId === "ai") {
      if (!isExampleAIAllowed(undefined, currentStack.webFrontend)) {
        return "AI example not compatible with Solid or Astro frontend";
      }
      if (currentStack.backend === "convex") {
        const hasIncompatibleFrontend = currentStack.webFrontend.some((f) =>
          CONVEX_AI_INCOMPATIBLE_FRONTENDS.some((value) => value === f),
        );
        if (hasIncompatibleFrontend) {
          const frontendName = currentStack.webFrontend.find((f) =>
            CONVEX_AI_INCOMPATIBLE_FRONTENDS.some((value) => value === f),
          );
          return `Convex AI example only supports React-based frontends (not ${frontendName})`;
        }
      }
    }
  }

  if (category === "webDeploy" && optionId !== "none") {
    if (!currentStack.webFrontend.some((f) => f !== "none")) {
      return "Web deployment requires a web frontend";
    }
    if (optionId === "docker") {
      const dockerDesktopConflict = getDockerDesktopConflict(
        currentStack.addons,
        currentStack.webFrontend,
        currentStack.backend,
        currentStack.auth,
      );
      if (dockerDesktopConflict) {
        return `Docker cannot serve the static output required by ${dockerDesktopConflict.selectedDesktopAddons.join(" and ")} on ${dockerDesktopConflict.affectedFrontend}`;
      }
    }
    if (optionId === "prisma" && !supportsPrismaWebDeploy(currentStack.webFrontend)) {
      return "Prisma requires TanStack Router, Next.js, Nuxt, Astro, React Router, TanStack Start, SvelteKit, or Solid";
    }
    if (optionId === "prisma") {
      const prismaDesktopConflict = getPrismaDesktopConflict(
        currentStack.addons,
        currentStack.webFrontend,
      );
      if (prismaDesktopConflict) {
        return `Prisma cannot deploy the static output required by ${prismaDesktopConflict.selectedDesktopAddons.join(" and ")} on ${prismaDesktopConflict.affectedFrontend}`;
      }
    }
    if (optionId === "aws" && !supportsAwsWebDeploy(currentStack.webFrontend)) {
      return "AWS requires TanStack Router, Next.js, Nuxt, Astro, React Router, TanStack Start, Solid, or Svelte";
    }
    if (optionId === "cloudflare") {
      const issue = getCloudflareNextIssue({ ...currentStack, webDeploy: "cloudflare" });
      if (issue) return issue;
    }
  }

  if (
    category === "webDeploy" &&
    currentStack.dbSetup === "d1" &&
    isSelfHostedFullstackBackend(currentStack.backend) &&
    optionId !== "cloudflare"
  ) {
    return "D1 with a self fullstack backend requires Cloudflare web deployment";
  }

  if (category === "serverDeploy") {
    if (optionId === "cloudflare") {
      if (!supportsServerDeployRuntime(optionId, currentStack.runtime))
        return "Cloudflare requires Workers runtime";
      if (
        getStackBackend(currentStack.backend) !== "nitro" &&
        !supportsRuntimeBackend("workers", getStackBackend(currentStack.backend))
      )
        return "Cloudflare requires Hono or Nitro backend";
    }
    if (optionId === "docker" && !supportsServerDeployRuntime(optionId, currentStack.runtime)) {
      return "Docker server deployment requires the Bun or Node runtime";
    }
    if (optionId === "vercel" && !supportsServerDeployRuntime(optionId, currentStack.runtime)) {
      return "Vercel server deployment requires the Node runtime";
    }
    if (optionId === "prisma" && !supportsServerDeployRuntime(optionId, currentStack.runtime)) {
      return "Prisma server deployment requires the Bun or Node runtime";
    }
    if (optionId === "aws" && !supportsServerDeployRuntime(optionId, currentStack.runtime)) {
      return "AWS server deployment requires the Bun, Node.js, or Lambda runtime";
    }
    if (
      (optionId === "hetzner" ||
        optionId === "fly" ||
        optionId === "railway" ||
        optionId === "neon") &&
      !supportsServerDeployRuntime(optionId, currentStack.runtime)
    ) {
      const name =
        TECH_OPTIONS.serverDeploy.find((option) => option.id === optionId)?.name ?? optionId;
      return `${name} server deployment requires the Bun or Node runtime`;
    }
    if (optionId === "aws") {
      const backend = getStackBackend(currentStack.backend);
      if (backend !== "none" && !SERVER_BACKENDS.includes(backend)) {
        return "AWS server deployment requires Hono, Express, Fastify, or Elysia backend";
      }
    }
    if (optionId !== "none") {
      if (
        getBackendDisabledOptions(getStackBackend(currentStack.backend)).some(
          (key) => key === "serverDeploy",
        )
      ) {
        return "Server deployment not needed for this backend";
      }
    }
    if (
      optionId === "none" &&
      (currentStack.runtime === "workers" || currentStack.runtime === "lambda")
    ) {
      return `${currentStack.runtime === "workers" ? "Workers" : "Lambda"} requires server deployment`;
    }
  }

  if (category === "emailDeploy" && optionId === "cloudflare") {
    if (
      !supportsCloudflareEmailDeploy(
        getStackBackend(currentStack.backend),
        currentStack.webDeploy,
        currentStack.serverDeploy,
      )
    ) {
      return "Cloudflare Email Sending requires a Cloudflare Workers deployment";
    }
  }

  if (category === "portless" && optionId === "true") {
    const reason = getPortlessDisabledReason(currentStack);
    if (reason) return reason;
  }

  return null;
};

export const isOptionCompatible = (
  currentStack: StackState,
  category: keyof typeof TECH_OPTIONS,
  optionId: string,
): boolean => {
  if (currentStack.yolo === "true") {
    return true;
  }
  return getDisabledReason(currentStack, category, optionId) === null;
};
