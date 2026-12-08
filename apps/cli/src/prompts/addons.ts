import { DEFAULT_CONFIG } from "../constants";
import {
  type Addons,
  AddonsSchema,
  type Auth,
  type Backend,
  type Frontend,
  type ProjectConfig,
  type Runtime,
} from "../types";
import { isProviderAddon, PROVIDER_ADDON_META } from "../types";
import {
  CAPTCHA_ADDONS,
  OBSERVABILITY_ADDONS,
  TASK_RUNNER_ADDONS,
  isBetterAuthPluginAddon,
  getCompatibleAddons,
  validateAddonCompatibility,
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
  "frontend" | "addons" | "auth" | "backend" | "runtime"
>;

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
    case "turnstile":
      label = "Cloudflare Turnstile";
      hint = "CAPTCHA on Better Auth sign-up and sign-in (Cloudflare + Alchemy)";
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
  "Code Quality": ["biome", "oxlint", "eslint", "ultracite", "husky", "lefthook"],
  Documentation: ["starlight", "fumadocs"],
  "Platform Extensions": ["pwa", "tauri", "electrobun", "opentui", "wxt"],
  Observability: ["evlog", "axiom"],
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
  Configuration: ["varlock"],
  "AI & Agent Tools": ["skills", "mcp"],
};

const ESLINT_VITE_PLUS_EXCLUSIVE = ["eslint", "vite-plus"] as const satisfies readonly Addons[];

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

function validateAddonSelection(selected: Addons[] | undefined) {
  const selectedTaskRunners = selected?.filter((addon) => TASK_RUNNER_ADDONS.includes(addon)) ?? [];
  if (selectedTaskRunners.length > 1) {
    return "Choose Turborepo, Nx, or Vite+ as your task runner, not more than one.";
  }

  if (selected?.includes("eslint") && selected.includes("vite-plus")) {
    return "Choose ESLint + Prettier or Vite+, not both. Vite+ already provides linting and formatting.";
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
}

export async function getAddonsChoice(
  addons?: Addons[],
  frontends?: Frontend[],
  auth?: Auth,
  backend?: Backend,
  runtime?: Runtime,
  previousValue?: Addons[],
) {
  if (addons !== undefined) return addons;

  const allAddons = AddonsSchema.options.filter(
    (addon) => addon !== "none" && !isProviderAddon(addon),
  );
  const groupedOptions = createGroupedOptions();

  const frontendsArray = frontends || [];

  for (const addon of allAddons) {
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
      CAPTCHA_ADDONS,
      ESLINT_VITE_PLUS_EXCLUSIVE,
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
        !isProviderAddon(addon) &&
        addon !== "varlock" &&
        addon !== "recaptcha" &&
        !isBetterAuthPluginAddon(addon),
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
      CAPTCHA_ADDONS,
      ESLINT_VITE_PLUS_EXCLUSIVE,
    ],
    validate: validateAddonSelection,
  });

  if (!Array.isArray(response)) throw new UserCancelledError({ message: "Operation cancelled" });

  return response;
}
