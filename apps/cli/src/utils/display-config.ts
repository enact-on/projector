import { getPaymentProvider, isPaymentProviderId } from "@better-t-stack/types";
import pc from "picocolors";

import {
  getI18nIntegrations,
  I18N_LIBRARY_META,
  PROVIDER_ADDONS,
  PROVIDER_ADDON_META,
  type Addons,
  type ProjectConfig,
} from "../types";

const PROVIDER_ADDON_LABELS: Record<Addons, string> = Object.assign(
  {},
  ...PROVIDER_ADDONS.map((id) => ({ [id]: PROVIDER_ADDON_META[id].label })),
);

function isProviderAddonLabel(value: string): value is Addons {
  return Object.hasOwn(PROVIDER_ADDON_LABELS, value);
}

export type ConfigDisplayRow = {
  label: string;
  value: string;
};

export type ConfigDisplaySection = {
  title: string;
  rows: ConfigDisplayRow[];
};

type ConfigDisplayValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | readonly ConfigDisplayValue[];

const VALUE_LABELS = {
  none: "None",
  "tanstack-router": "TanStack Router",
  "react-router": "React Router",
  "tanstack-start": "TanStack Start",
  next: "Next.js",
  nuxt: "Nuxt",
  svelte: "SvelteKit",
  solid: "Solid",
  astro: "Astro",
  "native-bare": "Expo (bare)",
  "native-uniwind": "Expo + Uniwind",
  "native-unistyles": "Expo + Unistyles",
  hono: "Hono",
  express: "Express",
  fastify: "Fastify",
  elysia: "Elysia",
  nitro: "Nitro",
  convex: "Convex",
  self: "Fullstack framework",
  bun: "Bun",
  node: "Node.js",
  workers: "Cloudflare Workers",
  lambda: "AWS Lambda",
  trpc: "tRPC",
  orpc: "oRPC",
  sqlite: "SQLite",
  postgres: "PostgreSQL",
  mysql: "MySQL",
  mongodb: "MongoDB",
  drizzle: "Drizzle",
  prisma: "Prisma",
  mongoose: "Mongoose",
  "better-auth": "Better Auth",
  clerk: "Clerk",
  polar: "Polar",
  "react-email": "React Email",
  ses: "Amazon SES",
  pwa: "PWA",
  tauri: "Tauri",
  electrobun: "Electrobun",
  biome: "Biome",
  oxlint: "Oxlint + Oxfmt",
  eslint: "ESLint + Prettier",
  ultracite: "Ultracite",
  lefthook: "Lefthook",
  husky: "Husky",
  turborepo: "Turborepo",
  nx: "Nx",
  "vite-plus": "Vite+",
  vitest: "Vitest",
  playwright: "Playwright",
  stryker: "Stryker",
  starlight: "Starlight",
  fumadocs: "Fumadocs",
  opentui: "OpenTUI",
  wxt: "WXT",
  skills: "Agent skills",
  mcp: "MCP servers",
  evlog: "evlog",
  axiom: "Axiom",
  sentry: "Sentry",
  posthog: "PostHog",
  onesignal: "OneSignal",
  mastra: "Mastra",
  "assistant-ui": "assistant-ui",
  copilotkit: "CopilotKit",
  turnstile: "Cloudflare Turnstile",
  recaptcha: "Google reCAPTCHA",
  "auth-organization": "Organizations & team billing",
  "auth-admin": "Admin roles",
  "auth-two-factor": "Two-factor auth",
  "auth-passkey": "Passkeys",
  "auth-magic-link": "Magic link",
  "auth-email-otp": "Email OTP",
  "auth-social": "Social login",
  "auth-emails": "Email verification & password reset",
  varlock: "Varlock",
  "bundle-analyzer": "Bundle Analyzer",
  "example-feature": "Example feature",
  "github-actions": "GitHub Actions CI",
  knip: "knip",
  "anti-slop": "Anti-slop rules",
  stylelint: "Stylelint",
  "dependency-cruiser": "dependency-cruiser",
  boundaries: "JS Boundaries",
  commitlint: "commitlint",
  "strict-hooks": "Strict hooks",
  "env-check": "Env check",
  todo: "Todo app",
  ai: "AI chat",
  turso: "Turso",
  neon: "Neon",
  planetscale: "PlanetScale",
  supabase: "Supabase",
  "prisma-postgres": "Prisma Postgres",
  "mongodb-atlas": "MongoDB Atlas",
  d1: "Cloudflare D1",
  aurora: "AWS Aurora",
  docker: "Docker",
  cloudflare: "Cloudflare",
  aws: "AWS",
  vercel: "Vercel",
  hetzner: "Hetzner",
  fly: "Fly.io",
  railway: "Railway",
  alchemy: "Alchemy",
  auto: "Automatic",
  manual: "Manual",
  npm: "npm",
  pnpm: "pnpm",
  baseui: "Base UI",
  radixui: "Radix UI",
  "react-aria": "React Aria",
} satisfies Record<string, string>;

function isKnownValueLabel(value: string): value is keyof typeof VALUE_LABELS {
  return Object.hasOwn(VALUE_LABELS, value);
}

export function formatConfigValue(value: ConfigDisplayValue): string {
  if (value === true) return "Yes";
  if (value === false) return "No";
  if (Array.isArray(value)) {
    return value.length > 0 ? value.map(formatConfigValue).join(", ") : "None";
  }

  const text = String(value);
  if (isPaymentProviderId(text)) return getPaymentProvider(text).label;
  if (isKnownValueLabel(text)) return VALUE_LABELS[text];
  if (isProviderAddonLabel(text)) return PROVIDER_ADDON_LABELS[text];
  return text
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function formatShadcn(config: NonNullable<ProjectConfig["shadcn"]>): string {
  const parts = [formatConfigValue(config.base ?? "baseui")];
  if (config.preset) parts.push(`preset ${config.preset}`);
  if (config.rtl) parts.push("RTL");
  if (config.pointer) parts.push("pointer");
  return parts.join(" · ");
}

function section(
  title: string,
  entries: Array<[label: string, value: ConfigDisplayValue, format?: "raw"]>,
): ConfigDisplaySection | undefined {
  const rows = entries
    .filter(([, value]) => value !== undefined)
    .map(([label, value, format]) => ({
      label,
      value: format === "raw" ? String(value) : formatConfigValue(value),
    }));

  return rows.length > 0 ? { title, rows } : undefined;
}

function getI18nEntries(
  config: Partial<ProjectConfig>,
): Array<[label: string, value: ConfigDisplayValue, format?: "raw"]> {
  const library = config.i18n;
  if (library === undefined || library === "none") return [];

  const entries: Array<[label: string, value: ConfigDisplayValue, format?: "raw"]> = [
    ["i18n", I18N_LIBRARY_META[library].label],
  ];
  const options = config.i18nOptions;
  if (options) {
    entries.push(["Locales", options.locales.join(", "), "raw"]);
    entries.push(["Routing", options.routing?.strategy ?? "cookie"]);
  }

  const integrations = getI18nIntegrations(config, library).map((integration) => integration.label);
  if (integrations.length > 0) {
    entries.push(["Also sets up", integrations.join(", "), "raw"]);
  }

  return entries;
}

function formatUserRoles(roles: ProjectConfig["userRoles"]): string | undefined {
  if (roles === undefined || roles.length === 0) return undefined;
  return roles
    .map((role) => {
      const details = [
        ...(role.profileTable ? ["profile table"] : []),
        ...(role.apps === undefined ? [] : [`apps: ${role.apps.join(", ") || "none"}`]),
      ];
      return details.length > 0 ? `${role.name} (${details.join("; ")})` : role.name;
    })
    .join(", ");
}

function formatExtraApps(apps: ProjectConfig["extraApps"]): string | undefined {
  if (apps === undefined || apps.length === 0) return undefined;
  return apps
    .map((app) => {
      const framework = app.kind === "backend" ? app.backend : app.frontend;
      const runtime = app.kind === "backend" && app.runtime ? ` on ${app.runtime}` : "";
      return `apps/${app.name} (${framework}${runtime})`;
    })
    .join(", ");
}

export function getConfigSections(config: Partial<ProjectConfig>): ConfigDisplaySection[] {
  return [
    section("Project", [
      ["Name", config.projectName, "raw"],
      ["Directory", config.relativePath, "raw"],
    ]),
    section("Application", [
      ["Frontend", config.frontend],
      ["Backend", config.backend],
      ["Runtime", config.runtime],
      ["API", config.api],
      ["More apps", formatExtraApps(config.extraApps), "raw"],
    ]),
    section("Data", [
      ["Database", config.database],
      ["ORM", config.orm],
      ["Setup", config.dbSetup],
      ["Provisioning", config.dbSetupOptions?.mode],
    ]),
    section("Product", [
      ["Auth", config.auth],
      ["Payments", config.payments],
      ["Email renderer", config.emailRenderer],
      ["Addons", config.addons],
      ["User types", formatUserRoles(config.userRoles), "raw"],
      ["Row-level security", config.rls || undefined],
      ["Separate sign-in per app", config.separateSessions || undefined],
      ...getI18nEntries(config),
      ["shadcn", config.shadcn ? formatShadcn(config.shadcn) : undefined, "raw"],
    ]),
    section("Delivery", [
      ["Web deploy", config.webDeploy],
      ["Server deploy", config.serverDeploy],
      ["Email deploy", config.emailDeploy],
      ["Package manager", config.packageManager],
      ["Git", config.git],
      ["Install deps", config.install],
      ["Portless", config.portless || undefined],
    ]),
  ].filter((value): value is ConfigDisplaySection => value !== undefined);
}

export function displayConfig(config: Partial<ProjectConfig>): string {
  const sections = getConfigSections(config);
  if (sections.length === 0) {
    return pc.yellow("No configuration selected.");
  }

  return sections
    .map(({ title, rows }) => {
      const labelWidth = Math.max(...rows.map(({ label }) => label.length));
      const renderedRows = rows
        .map(({ label, value }) => `  ${pc.dim(label.padEnd(labelWidth))}  ${value}`)
        .join("\n");
      return `${pc.magenta(pc.bold(title))}\n${renderedRows}`;
    })
    .join("\n\n");
}
