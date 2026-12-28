import { DEFAULT_CONFIG } from "../constants";
import {
  type Addons,
  AddonsSchema,
  type API,
  type Auth,
  type Backend,
  type Database,
  type DatabaseSetup,
  type Frontend,
  type ORM,
  type ProjectConfig,
  type Runtime,
} from "../types";
import { isProviderAddon, PROVIDER_ADDON_META } from "../types";
import {
  CAPTCHA_ADDONS,
  OBSERVABILITY_ADDONS,
  ROOT_SERVICE_WORKER_ADDONS,
  AI_CHAT_UI_ADDONS,
  TASK_RUNNER_ADDONS,
  STRYKER_APIS,
  isBetterAuthPluginAddon,
  getCompatibleAddons,
  validateAddonCompatibility,
  validateExampleFeatureCompatibility,
} from "../utils/compatibility-rules";
import { UserCancelledError } from "../utils/errors";
import { isCancel, navigableGroupMultiselect } from "./navigable";

type AddonOption = {
  value: Addons;
  label: string;
  hint: string;
};

interface AddonDisplay {
  label: string;
  hint: string;
}

type AddonProjectConfig = Pick<
  ProjectConfig,
  "frontend" | "addons" | "auth" | "backend" | "runtime" | "api"
>;

/** Stryker mutation-tests packages/api, which only tRPC and oRPC projects have. */
function supportsStryker(api: API | undefined): boolean {
  return api === undefined || STRYKER_APIS.some((value) => value === api);
}

function getAddonDisplay(addon: Addons): AddonDisplay {
  let label: string;
  let hint: string;

  switch (addon) {
    case "turborepo":
      label = "Turborepo";
      hint = "High-performance build system";
      break;
    case "nx":
      label = "Nx";
      hint = "Smart monorepo orchestration and task graph";
      break;
    case "vite-plus":
      label = "Vite+";
      hint = "Unified Vite toolchain and workspace task runner";
      break;
    case "vitest":
      label = "Vitest";
      hint = "Unit tests with coverage for web, server, and API workspaces";
      break;
    case "playwright":
      label = "Playwright";
      hint = "Browser end-to-end tests for the web app";
      break;
    case "stryker":
      label = "Stryker";
      hint = "Weekly mutation testing of the API package, reported in a pull request";
      break;
    case "pwa":
      label = "PWA";
      hint = "Make your app installable and work offline";
      break;
    case "tauri":
      label = "Tauri";
      hint = "Build native desktop apps from your web frontend";
      break;
    case "electrobun":
      label = "Electrobun";
      hint = "Wrap web frontends in a lightweight desktop shell";
      break;
    case "biome":
      label = "Biome";
      hint = "Format, lint, and more";
      break;
    case "oxlint":
      label = "Oxlint";
      hint = "Oxlint + Oxfmt (linting & formatting)";
      break;
    case "eslint":
      label = "ESLint + Prettier";
      hint = "ESLint + Prettier (oxlint, Vite+, or Biome preferred)";
      break;
    case "ultracite":
      label = "Ultracite";
      hint = "Zero-config preset for Biome or Oxlint with AI integration";
      break;
    case "lefthook":
      label = "Lefthook";
      hint = "Fast and powerful Git hooks manager";
      break;
    case "husky":
      label = "Husky";
      hint = "Modern native Git hooks made easy";
      break;
    case "starlight":
      label = "Starlight";
      hint = "Build stellar docs with astro";
      break;
    case "fumadocs":
      label = "Fumadocs";
      hint = "Build excellent documentation site";
      break;
    case "opentui":
      label = "OpenTUI";
      hint = "Build terminal user interfaces";
      break;
    case "wxt":
      label = "WXT";
      hint = "Build browser extensions";
      break;
    case "skills":
      label = "Skills";
      hint = "AI coding agent skills for your stack";
      break;
    case "mcp":
      label = "MCP";
      hint = "Install MCP servers, including Better T Stack, via add-mcp";
      break;
    case "evlog":
      label = "evlog";
      hint = "Request logging with Better Auth context and AI SDK telemetry";
      break;
    case "axiom":
      label = "Axiom";
      hint = "Managed production observability through evlog and Alchemy";
      break;
    case "sentry":
      label = "Sentry";
      hint = "Error monitoring, tracing, and session replay with Sentry's framework SDKs";
      break;
    case "posthog":
      label = "PostHog";
      hint = "Product analytics, session recording, and feature flags";
      break;
    case "onesignal":
      label = "OneSignal";
      hint = "Web and mobile push notifications, linked to signed-in users";
      break;
    case "mastra":
      label = "Mastra";
      hint = "TypeScript AI agent framework with a Gemini agent, chat endpoint, and Studio";
      break;
    case "assistant-ui":
      label = "assistant-ui";
      hint = "ChatGPT-style chat page built from assistant-ui primitives";
      break;
    case "copilotkit":
      label = "CopilotKit";
      hint = "CopilotKit chat page and runtime endpoint (AG-UI)";
      break;
    case "turnstile":
      label = "Cloudflare Turnstile";
      hint = "CAPTCHA on Better Auth sign-up and sign-in (Cloudflare + Alchemy)";
      break;
    case "env-check":
      label = "Env check";
      hint = "Lint .env files against a Zod spec with env:check";
      break;
    case "commitlint":
      label = "commitlint";
      hint = "Enforce Conventional Commits on every commit message";
      break;
    case "strict-hooks":
      label = "Strict hooks";
      hint = "Check types on commit and affected workspaces on push";
      break;
    case "boundaries":
      label = "JS Boundaries";
      hint = "Enforce monorepo architecture rules with lint:architecture";
      break;
    case "dependency-cruiser":
      label = "dependency-cruiser";
      hint = "Catch circular, missing and undeclared imports with lint:deps";
      break;
    case "knip":
      label = "knip";
      hint = "Find unused files, exports and dependencies with lint:unused";
      break;
    case "anti-slop":
      label = "Anti-slop rules";
      hint = "Oxlint rules against type casts, unknown inputs and widened types, with lint:slop";
      break;
    case "stylelint":
      label = "Stylelint";
      hint = "Strict CSS rules that keep styles on the design tokens, with lint:css";
      break;
    case "bundle-analyzer":
      label = "Bundle Analyzer";
      hint = "Client bundle treemaps with analyze and size budgets with size";
      break;
    case "github-actions":
      label = "GitHub Actions";
      hint = "A CI workflow that runs every check on pull requests";
      break;
    case "example-feature":
      label = "Example feature";
      hint = "A Projects screen to copy: table, form, permissions, seed data and tests";
      break;
    case "recaptcha":
      label = "Google reCAPTCHA";
      hint = "reCAPTCHA v3 on Better Auth sign-up, sign-in, and password reset";
      break;
    case "auth-organization":
      label = "Organizations";
      hint = "Multi-tenant workspaces, roles, invitations, and per-organization Stripe plans";
      break;
    case "auth-admin":
      label = "Admin";
      hint = "App-wide admin role, user management, bans, and impersonation";
      break;
    case "auth-two-factor":
      label = "Two-factor auth";
      hint = "TOTP authenticator apps with backup codes and trusted devices";
      break;
    case "auth-passkey":
      label = "Passkeys";
      hint = "Passwordless sign-in with WebAuthn passkeys";
      break;
    case "auth-magic-link":
      label = "Magic link";
      hint = "Passwordless sign-in through an emailed link";
      break;
    case "auth-email-otp":
      label = "Email OTP";
      hint = "Passwordless sign-in through a one-time email code";
      break;
    case "auth-social":
      label = "Social login";
      hint = "Google and GitHub sign-in with account linking";
      break;
    case "auth-emails":
      label = "Email verification & password reset";
      hint = "Verify emails on sign-up and reset forgotten passwords";
      break;
    case "varlock":
      label = "Varlock";
      hint = "Validate environment variables and generate typed accessors";
      break;
    default:
      if (isProviderAddon(addon)) {
        const { label: providerLabel, hint: providerHint } = PROVIDER_ADDON_META[addon];
        return { label: providerLabel, hint: providerHint };
      }
      label = addon;
      hint = `Add ${addon}`;
  }

  return { label, hint };
}

const ADDON_GROUPS = {
  "Monorepo & Tasks": ["turborepo", "nx", "vite-plus"],
  "Code Quality": [
    "biome",
    "oxlint",
    "eslint",
    "ultracite",
    "husky",
    "lefthook",
    "commitlint",
    "strict-hooks",
    "boundaries",
    "dependency-cruiser",
    "knip",
    "anti-slop",
    "stylelint",
    "bundle-analyzer",
  ],
  Testing: ["vitest", "playwright", "stryker", "github-actions"],
  Documentation: ["starlight", "fumadocs"],
  "Platform Extensions": ["pwa", "tauri", "electrobun", "opentui", "wxt"],
  Observability: ["evlog", "axiom", "sentry"],
  Analytics: ["posthog"],
  Notifications: ["onesignal"],
  Authentication: [
    "auth-organization",
    "auth-emails",
    "auth-social",
    "auth-two-factor",
    "auth-passkey",
    "auth-magic-link",
    "auth-email-otp",
    "auth-admin",
  ],
  Security: ["turnstile", "recaptcha"],
  Configuration: ["varlock", "env-check"],
  "AI & Agent Tools": ["mastra", "assistant-ui", "copilotkit", "skills", "mcp"],
  "Starter Code": ["example-feature"],
};

const ESLINT_VITE_PLUS_EXCLUSIVE = ["eslint", "vite-plus"] as const satisfies readonly Addons[];
const VITEST_VITE_PLUS_EXCLUSIVE = ["vitest", "vite-plus"] as const satisfies readonly Addons[];

function createGroupedOptions(): Record<string, AddonOption[]> {
  return Object.fromEntries(Object.keys(ADDON_GROUPS).map((group) => [group, [] as AddonOption[]]));
}

function addOptionToGroup(groupedOptions: Record<string, AddonOption[]>, option: AddonOption) {
  for (const [group, addons] of Object.entries(ADDON_GROUPS)) {
    if (addons.includes(option.value)) {
      groupedOptions[group]?.push(option);
      return;
    }
  }
}

function sortAndPruneGroupedOptions(groupedOptions: Record<string, AddonOption[]>) {
  Object.keys(groupedOptions).forEach((group) => {
    if (groupedOptions[group].length === 0) {
      delete groupedOptions[group];
      return;
    }

    const groupOrder = ADDON_GROUPS[group as keyof typeof ADDON_GROUPS] || [];
    groupedOptions[group].sort((a, b) => {
      const indexA = groupOrder.indexOf(a.value);
      const indexB = groupOrder.indexOf(b.value);
      return indexA - indexB;
    });
  });
}

function validateAddonSelection(
  selected: Addons[] | undefined,
  existingAddons: readonly Addons[] = [],
) {
  const selectedTaskRunners = selected?.filter((addon) => TASK_RUNNER_ADDONS.includes(addon)) ?? [];
  if (selectedTaskRunners.length > 1) {
    return "Choose Turborepo, Nx, or Vite+ as your task runner, not more than one.";
  }

  if (selected?.includes("eslint") && selected.includes("vite-plus")) {
    return "Choose ESLint + Prettier or Vite+, not both. Vite+ already provides linting and formatting.";
  }

  if (selected?.includes("vitest") && selected.includes("vite-plus")) {
    return "Choose Vitest or Vite+, not both. Vite+ already runs Vitest through `vp test`.";
  }

  if (
    selected?.includes("stryker") &&
    !selected.includes("vitest") &&
    !existingAddons.includes("vitest")
  ) {
    return "Stryker needs Vitest: select Vitest too, since Stryker runs its tests against each mutant.";
  }

  if (selected?.includes("example-feature")) {
    const example = validateExampleFeatureCompatibility({ addons: selected });
    if (!example.isCompatible) return example.reason;
  }

  if (ROOT_SERVICE_WORKER_ADDONS.every((addon) => selected?.includes(addon))) {
    return "Choose PWA or OneSignal, not both. Each registers a service worker at the site root.";
  }

  const selectedCaptchaAddons = selected?.filter((addon) => CAPTCHA_ADDONS.includes(addon)) ?? [];
  if (selectedCaptchaAddons.length > 1) {
    return "Choose Cloudflare Turnstile or Google reCAPTCHA, not both.";
  }

  const selectedObservabilityAddons =
    selected?.filter((addon) => OBSERVABILITY_ADDONS.includes(addon)) ?? [];
  if (selectedObservabilityAddons.length > 1) {
    return "Choose evlog or Axiom, not both. Axiom already includes evlog.";
  }

  const selectedChatUiAddons = selected?.filter((addon) => AI_CHAT_UI_ADDONS.includes(addon)) ?? [];
  if (selectedChatUiAddons.length > 1) {
    return "Choose assistant-ui or CopilotKit as your chat UI, not both.";
  }
}

export async function getAddonsChoice(
  addons?: Addons[],
  frontends?: Frontend[],
  auth?: Auth,
  backend?: Backend,
  runtime?: Runtime,
  previousValue?: Addons[],
  api?: API,
  orm?: ORM,
  database?: Database,
  dbSetup?: DatabaseSetup,
) {
  if (addons !== undefined) return addons;

  const allAddons = AddonsSchema.options.filter(
    (addon) => addon !== "none" && !isProviderAddon(addon),
  );
  const groupedOptions = createGroupedOptions();

  const frontendsArray = frontends || [];

  for (const addon of allAddons) {
    if (addon === "stryker" && !supportsStryker(api)) continue;
    if (addon === "example-feature") {
      const stack = { addons: ["auth-organization"] as const, auth, api, orm, database, dbSetup };
      if (!validateExampleFeatureCompatibility(stack).isCompatible) continue;
    }
    const { isCompatible } = validateAddonCompatibility(
      addon,
      frontendsArray,
      auth,
      backend,
      runtime,
    );
    if (!isCompatible) continue;

    const { label, hint } = getAddonDisplay(addon);
    const option = { value: addon, label, hint };
    addOptionToGroup(groupedOptions, option);
  }

  sortAndPruneGroupedOptions(groupedOptions);

  const initialValues = (previousValue ?? DEFAULT_CONFIG.addons).filter((addonValue) =>
    Object.values(groupedOptions).some((options) =>
      options.some((opt) => opt.value === addonValue),
    ),
  );

  const response = await navigableGroupMultiselect<Addons>({
    message: "Pick addons",
    options: groupedOptions,
    initialValues: initialValues,
    required: false,
    exclusive: [
      TASK_RUNNER_ADDONS,
      OBSERVABILITY_ADDONS,
      ESLINT_VITE_PLUS_EXCLUSIVE,
      VITEST_VITE_PLUS_EXCLUSIVE,
      ROOT_SERVICE_WORKER_ADDONS,
      AI_CHAT_UI_ADDONS,
      CAPTCHA_ADDONS,
    ],
    validate: validateAddonSelection,
  });

  if (isCancel(response)) throw new UserCancelledError({ message: "Operation cancelled" });

  return response;
}

export async function getAddonsToAdd(config: AddonProjectConfig) {
  const groupedOptions = createGroupedOptions();

  const frontendArray = config.frontend || [];

  const compatibleAddons = getCompatibleAddons(
    AddonsSchema.options.filter(
      (addon) =>
        addon !== "none" &&
        addon !== "axiom" &&
        addon !== "turnstile" &&
        addon !== "sentry" &&
        addon !== "posthog" &&
        addon !== "onesignal" &&
        addon !== "mastra" &&
        addon !== "assistant-ui" &&
        addon !== "copilotkit" &&
        !isProviderAddon(addon) &&
        addon !== "varlock" &&
        addon !== "env-check" &&
        addon !== "recaptcha" &&
        addon !== "example-feature" &&
        !isBetterAuthPluginAddon(addon) &&
        (addon !== "stryker" || supportsStryker(config.api)),
    ),
    frontendArray,
    config.addons,
    config.auth,
    config.backend,
    config.runtime,
  );

  for (const addon of compatibleAddons) {
    const { label, hint } = getAddonDisplay(addon);
    const option = { value: addon, label, hint };
    addOptionToGroup(groupedOptions, option);
  }

  sortAndPruneGroupedOptions(groupedOptions);

  if (Object.keys(groupedOptions).length === 0) {
    return [];
  }

  const response = await navigableGroupMultiselect<Addons>({
    message: "Select addons to add",
    options: groupedOptions,
    required: false,
    exclusive: [
      TASK_RUNNER_ADDONS,
      OBSERVABILITY_ADDONS,
      ESLINT_VITE_PLUS_EXCLUSIVE,
      VITEST_VITE_PLUS_EXCLUSIVE,
      ROOT_SERVICE_WORKER_ADDONS,
      AI_CHAT_UI_ADDONS,
      CAPTCHA_ADDONS,
    ],
    validate: (selected) => validateAddonSelection(selected, config.addons),
  });

  if (!Array.isArray(response)) throw new UserCancelledError({ message: "Operation cancelled" });

  return response;
}
