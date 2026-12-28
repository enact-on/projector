import { AUTH_EMAIL_ADDONS, type ProjectConfig } from "@better-t-stack/types";

import type { VirtualFileSystem } from "../core/virtual-fs";
import { isOptionalTelemetryEnvKey } from "./env-check";
import { hasLinter } from "./github-actions";
import { SES_ENV_KEYS } from "./production-env";

type Scripts = Record<string, string>;

/** What each optional variable turns on, and what the app does while it is empty. */
interface OptionalKey {
  enables: string;
  without: string;
}

const OPTIONAL_KEYS = {
  NODE_ENV: {
    enables:
      "`development` (the local `.env`) or `test`: emails printed to the console, no auth rate limits",
    without: "Production behaviour, as in a deployment.",
  },
  GOOGLE_CLIENT_ID: {
    enables: "Google sign-in; needs both",
    without: "The Google button is hidden.",
  },
  GOOGLE_CLIENT_SECRET: {
    enables: "Google sign-in; needs both",
    without: "The Google button is hidden.",
  },
  GITHUB_CLIENT_ID: {
    enables: "GitHub sign-in; needs both",
    without: "The GitHub button is hidden.",
  },
  GITHUB_CLIENT_SECRET: {
    enables: "GitHub sign-in; needs both",
    without: "The GitHub button is hidden.",
  },
  ADMIN_EMAILS: {
    enables: "The admin role for these verified emails (comma-separated)",
    without: "Nobody becomes an admin automatically.",
  },
  RESEND_API_KEY: {
    enables: "Sending auth emails through Resend",
    without:
      "Development prints emails to the server console; production throws instead of dropping them.",
  },
  EMAIL_FROM: { enables: "The sender address of auth emails", without: "Resend's test sender." },
  AUTH_EMAIL_DEV_LOG: {
    enables:
      "`true` prints unsent emails to the console on Cloudflare Workers, which count as production",
    without: "Emails are printed only where `NODE_ENV` is `development` or `test`.",
  },
  STRIPE_SECRET_KEY: {
    enables: "Billing; needs both",
    without: "Billing is off: billing requests answer that billing is not set up.",
  },
  STRIPE_WEBHOOK_SECRET: {
    enables: "Billing; needs both",
    without: "Billing is off: billing requests answer that billing is not set up.",
  },
  STRIPE_PRO_PRICE_ID: {
    enables: "The Pro plan's Stripe price",
    without: "Upgrading to Pro fails at Stripe.",
  },
  STRIPE_TEAM_PRICE_ID: {
    enables: "The Team plan's Stripe price",
    without: "Upgrading to Team fails at Stripe.",
  },
} satisfies Record<string, OptionalKey>;

function optionalKey(key: string): OptionalKey | undefined {
  return Object.hasOwn(OPTIONAL_KEYS, key)
    ? OPTIONAL_KEYS[key as keyof typeof OPTIONAL_KEYS]
    : undefined;
}

/** Amazon SES needs all of these in production; the README lists them as one row. */
const SES_ENV: OptionalKey = {
  enables: "Sending email through Amazon SES; needs all four. Required in production",
  without: "Development prints auth emails to the server console.",
};

function telemetryService(key: string): string | undefined {
  if (!isOptionalTelemetryEnvKey(key)) return undefined;
  if (key.includes("SENTRY")) return "Sentry error reporting";
  if (key.includes("POSTHOG")) return "PostHog analytics";
  return "OneSignal push notifications";
}

function appEnvExamples(vfs: VirtualFileSystem): [app: string, keys: string[]][] {
  const examples: [string, string[]][] = [];
  for (const file of vfs.getAllFiles().sort()) {
    const app = /^apps\/([^/]+)\/\.env\.example$/u.exec(file)?.[1];
    if (!app) continue;
    const keys = [...(vfs.readFile(file) ?? "").matchAll(/^([A-Z][A-Z0-9_]*)=/gmu)].map(
      (match) => match[1]!,
    );
    examples.push([app, keys]);
  }
  return examples;
}

/** A table of the variables the apps start without, and what changes while they are empty. */
export function generateOptionalSettingsSection(
  vfs: VirtualFileSystem,
  config: ProjectConfig,
): string {
  const usesSes = config.emailDeploy === "ses";
  // Keys that act together (an OAuth client ID and secret) share one row.
  const rows = new Map<string, { keys: string[]; app: string; enables: string; without: string }>();
  for (const [app, keys] of appEnvExamples(vfs)) {
    for (const key of keys) {
      const service = telemetryService(key);
      const entry =
        (usesSes && SES_ENV_KEYS.includes(key) ? SES_ENV : undefined) ??
        optionalKey(key) ??
        (service ? { enables: service, without: "The SDK stays off." } : undefined);
      if (!entry) continue;
      const id = `${app}\0${entry.enables}\0${entry.without}`;
      const row = rows.get(id);
      if (row) row.keys.push(key);
      else rows.set(id, { keys: [key], app, ...entry });
    }
  }
  if (rows.size === 0) return "";
  return `## Optional Settings

The apps start without these variables. Set them in the app's \`.env\` (or the deployment environment) to turn each feature on.

| Variable | App | Turns on | While empty |
| --- | --- | --- | --- |
${[...rows.values()]
  .map(
    ({ keys, app, enables, without }) =>
      `| ${keys.map((key) => `\`${key}\``).join(", ")} | ${app} | ${enables} | ${without} |`,
  )
  .join("\n")}
`;
}

/** Root scripts that gate a change, in the order to run them. */
const GATES: [script: string, description: string][] = [
  ["check-types", "TypeScript across every workspace, tests and config files included"],
  ["test", "Unit tests"],
  ["lint:unused", "Unused files, exports and dependencies (Knip)"],
  ["lint:slop", "Type casts, unknown inputs and widened types (anti-slop rules)"],
  ["lint:css", "Stylesheets against the design tokens (Stylelint)"],
  ["lint:architecture", "Import rules between apps, packages and layers"],
  ["lint:deps", "Dependency rules"],
  ["env:check:examples", "`.env.example` files against each app's env spec"],
  [
    "i18n:check",
    "Missing or invalid translations. Only the source locale ships translated, so run the translate skill first",
  ],
  ["build", "Production builds"],
  ["test:e2e", "Browser end-to-end tests"],
];

function runCommand(config: ProjectConfig, script: string): string {
  return `${config.packageManager} run ${script}`;
}

function execCommand(config: ProjectConfig, command: string): string {
  if (config.packageManager === "bun") return `bunx ${command}`;
  if (config.packageManager === "pnpm") return `pnpm exec ${command}`;
  return `npx ${command}`;
}

/**
 * The checks a change should pass locally and in CI, from the scripts this project has.
 * `freshCloneLine` describes the script that runs them all on a fresh clone, when there is one.
 */
export function generateQualityGatesSection(
  config: ProjectConfig,
  scripts: Scripts,
  freshCloneLine = "",
): string {
  const lines = GATES.filter(([script]) => scripts[script]).map(
    ([script, description]) => `- \`${runCommand(config, script)}\`: ${description}`,
  );
  if (config.addons.includes("ultracite")) {
    lines.splice(
      1,
      0,
      `- \`${execCommand(config, "ultracite check")}\`: Lint and formatting (\`ultracite fix\` applies the fixes)`,
    );
  }
  if (hasLinter(config)) {
    lines.splice(
      1,
      0,
      `- \`${runCommand(config, "check:ci")}\`: Lint and formatting (\`check\` applies the fixes)`,
    );
  }
  if (lines.length === 0) return "";
  if (freshCloneLine) lines.push(freshCloneLine);
  const ciNote = config.addons.includes("github-actions")
    ? `
GitHub runs them too (\`.github/workflows/ci.yml\`): the tests and the other checks side by side, with a table of results and times on the run's page. A workflow that is switched off checks nothing: GitHub does not run workflows in a new fork until someone enables them under the Actions tab, and anyone who may write to the repository can disable one there.
`
    : "";
  return `## Quality Gates

Run these before pushing and in CI; each fails on findings:

${lines.join("\n")}
${ciNote}`;
}

/** What to change between a local setup and a production deployment, for this stack. */
export function generateGoLiveSection(
  vfs: VirtualFileSystem,
  config: ProjectConfig,
  scripts: Scripts,
): string {
  const keys = new Set(appEnvExamples(vfs).flatMap(([, appKeys]) => appKeys));
  const has = (addon: ProjectConfig["addons"][number]) => config.addons.includes(addon);
  const items: string[] = [];

  if (keys.has("BETTER_AUTH_SECRET")) {
    items.push(
      "Set a new `BETTER_AUTH_SECRET` for production (`openssl rand -base64 32`); never reuse the local one.",
    );
  }
  const origins = ["BETTER_AUTH_URL", "CORS_ORIGIN"].filter((key) => keys.has(key));
  if (origins.length > 0) {
    items.push(`Set ${origins.map((key) => `\`${key}\``).join(" and ")} to the production URLs.`);
  }
  const serverUrl = [...keys].find((key) => key.endsWith("SERVER_URL"));
  if (serverUrl) {
    items.push(
      `Set \`${serverUrl}\` to the production API URL when building the web app; it is bundled at build time.`,
    );
  }
  if (keys.has("DATABASE_URL")) {
    items.push(
      scripts["db:migrate:deploy"]
        ? `Point \`DATABASE_URL\` at the production database. Commit migrations made with \`${runCommand(config, "db:generate")}\` and apply them with \`${runCommand(config, "db:migrate:deploy")}\`; \`db:push\` is for development.`
        : "Point `DATABASE_URL` at the production database and apply the schema before the first deploy.",
    );
  }
  if (config.database === "postgres") {
    items.push(
      "Run the production database in UTC: hosted Postgres usually does; otherwise run `ALTER DATABASE <name> SET timezone TO 'UTC';` as its owner.",
    );
  }
  if (config.auth === "better-auth" && AUTH_EMAIL_ADDONS.some((addon) => has(addon))) {
    items.push(
      config.emailDeploy === "ses"
        ? "Verify the `EMAIL_FROM` sender in Amazon SES; production does not print emails."
        : "Set `RESEND_API_KEY` and an `EMAIL_FROM` on a domain verified with Resend; production does not print emails.",
    );
  }
  if (keys.has("GOOGLE_CLIENT_ID") || keys.has("GITHUB_CLIENT_ID")) {
    items.push(
      "Register `<server URL>/api/auth/callback/<provider>` as the redirect URL of each OAuth app you enable.",
    );
  }
  if (keys.has("STRIPE_SECRET_KEY")) {
    items.push(
      "Set live `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`, and add a Stripe webhook endpoint at `<server URL>/api/auth/stripe/webhook`.",
    );
  }
  if (keys.has("STRIPE_PRO_PRICE_ID")) {
    items.push("Set `STRIPE_PRO_PRICE_ID` and `STRIPE_TEAM_PRICE_ID` to live prices.");
  }
  if (has("recaptcha")) {
    items.push("Replace the reCAPTCHA test keys with keys for your domain.");
  }
  if (keys.has("ADMIN_EMAILS")) {
    items.push("List the first administrators in `ADMIN_EMAILS`.");
  }
  if (items.length === 0) return "";
  return `## Going Live

${items.map((item) => `- [ ] ${item}`).join("\n")}
`;
}
