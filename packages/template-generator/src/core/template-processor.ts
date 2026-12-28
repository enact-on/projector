import {
  getSentryServerSetup,
  getSvelteKitSentryServerSetup,
  AUTH_EMAIL_ADDONS,
  BETTER_AUTH_PLUGIN_ADDONS,
  getClientApps,
  getI18nIntegrations,
  type ProjectConfig,
  restrictsAppAccess,
  usesAlchemyManagedDatabase,
  usesShadcnLocaleDirection,
} from "@better-t-stack/types";
import Handlebars from "handlebars";
import isBinaryPath from "is-binary-path";

import { getProfileTableRoles, usesPermissions } from "../template-handlers/access-control";
import { PRECOMPILED_TEMPLATES, PRECOMPILED_PARTIALS } from "../templates-precompiled.generated";
import { registerMessageHelpers } from "./message-helpers";
import { templatePartials } from "./template-partials";

registerMessageHelpers();

Handlebars.registerHelper("eq", (a, b) => a === b);
Handlebars.registerHelper("ne", (a, b) => a !== b);
Handlebars.registerHelper("and", (...args) => args.slice(0, -1).every(Boolean));
Handlebars.registerHelper("or", (...args) => args.slice(0, -1).some(Boolean));
Handlebars.registerHelper("not", (a) => !a);
Handlebars.registerHelper("includes", (arr, val) => Array.isArray(arr) && arr.includes(val));
/** Runs an installed package's bin with the project's package manager (`{{pmExec packageManager}} tool`). */
Handlebars.registerHelper("pmExec", (packageManager: string) =>
  packageManager === "pnpm" ? "pnpm exec" : packageManager === "npm" ? "npx" : "bunx",
);
/** True when an auth addon sends email through the generated `sendAuthEmail` helper. */
Handlebars.registerHelper(
  "hasAuthEmail",
  (addons) => Array.isArray(addons) && addons.some((addon) => AUTH_EMAIL_ADDONS.includes(addon)),
);
/** True when any Better Auth plugin addon (auth-*) is selected. */
Handlebars.registerHelper(
  "hasAuthPlugin",
  (addons) =>
    Array.isArray(addons) && addons.some((addon) => BETTER_AUTH_PLUGIN_ADDONS.includes(addon)),
);
/** True when the sign-in screen offers a method besides email and password. */
Handlebars.registerHelper(
  "hasAltSignIn",
  (addons) =>
    Array.isArray(addons) &&
    ["auth-social", "auth-magic-link", "auth-email-otp", "auth-passkey"].some((addon) =>
      addons.includes(addon),
    ),
);
/**
 * True when sign-up requires a verified email: by link with auth-emails, otherwise by code with
 * auth-email-otp. Usage: `{{#if (verifiesEmail addons)}}`.
 */
Handlebars.registerHelper(
  "verifiesEmail",
  (addons) =>
    Array.isArray(addons) && (addons.includes("auth-emails") || addons.includes("auth-email-otp")),
);
/**
 * True when email verification and password reset use emailed codes rather than links
 * (auth-email-otp without auth-emails). Usage: `{{#if (verifiesEmailByCode addons)}}`.
 */
Handlebars.registerHelper(
  "verifiesEmailByCode",
  (addons) =>
    Array.isArray(addons) && addons.includes("auth-email-otp") && !addons.includes("auth-emails"),
);
/**
 * True when two-factor accounts must be kept from email-only sign-in (a code or magic link),
 * which Better Auth's two-factor check does not cover.
 * Usage: `{{#if (guardsEmailSignInWithTwoFactor addons)}}`.
 */
Handlebars.registerHelper(
  "guardsEmailSignInWithTwoFactor",
  (addons) =>
    Array.isArray(addons) &&
    addons.includes("auth-two-factor") &&
    (addons.includes("auth-email-otp") || addons.includes("auth-magic-link")),
);
/**
 * True when account deletion must first check for organizations the user alone owns or a live
 * Stripe subscription. Usage: `{{#if (guardsAccountDeletion addons payments)}}`.
 */
Handlebars.registerHelper(
  "guardsAccountDeletion",
  (addons, payments) =>
    Array.isArray(addons) &&
    addons.some((addon) => BETTER_AUTH_PLUGIN_ADDONS.includes(addon)) &&
    (addons.includes("auth-organization") || payments === "stripe"),
);
/** Usage: `{{#if (hasProfileTables @root)}}`: some user type asked for a profile table. */
Handlebars.registerHelper(
  "hasProfileTables",
  (config: ProjectConfig) => getProfileTableRoles(config).length > 0,
);
/** Usage: `{{#if (restrictsAppAccess @root)}}`: some user type is kept out of some app. */
Handlebars.registerHelper("restrictsAppAccess", (config: ProjectConfig) =>
  restrictsAppAccess(config),
);
/** Usage: `{{#if (hasClientApp @root "web")}}`: the project has a client app by that name. */
Handlebars.registerHelper("hasClientApp", (config: ProjectConfig, app: string) =>
  getClientApps(config).includes(app),
);
/** Usage: `{{#if (usesPermissions @root)}}`: packages/auth/src/permissions.ts exists. */
Handlebars.registerHelper("usesPermissions", (config: ProjectConfig) => usesPermissions(config));
/** Usage: `{{#if (localizesEmails @root)}}`: the email templates render in the recipient's locale. */
Handlebars.registerHelper(
  "localizesEmails",
  (config: ProjectConfig) =>
    config.i18n !== "none" &&
    config.emailRenderer === "react-email" &&
    getI18nIntegrations(config, config.i18n).some(({ id }) => id === "react-email-locale"),
);
/** Organizations with Stripe bill per organization through `packages/auth/src/plans.ts`. */
Handlebars.registerHelper(
  "hasOrgBilling",
  (addons, payments) =>
    Array.isArray(addons) && addons.includes("auth-organization") && payments === "stripe",
);
/**
 * The shadcn Button's disabled prop: React Aria components take `isDisabled`,
 * the Base UI and Radix ones the native `disabled`.
 * Usage: `<Button {{disabledProp @root.shadcn}}={pending}>`.
 */
Handlebars.registerHelper("disabledProp", (shadcn: ProjectConfig["shadcn"]) =>
  shadcn?.base === "react-aria" ? "isDisabled" : "disabled",
);
Handlebars.registerHelper("usesShadcnDirection", (shadcn, i18n, i18nOptions) =>
  usesShadcnLocaleDirection({ shadcn, i18n, i18nOptions }),
);
// Mirrors the sanitizers expo prebuild applies when it suggests identifiers.
const reservedAndroidSegments = new Set([
  "abstract",
  "assert",
  "boolean",
  "break",
  "byte",
  "case",
  "catch",
  "char",
  "class",
  "const",
  "continue",
  "default",
  "do",
  "double",
  "else",
  "enum",
  "extends",
  "final",
  "finally",
  "float",
  "for",
  "goto",
  "if",
  "implements",
  "import",
  "instanceof",
  "int",
  "interface",
  "long",
  "native",
  "new",
  "package",
  "private",
  "protected",
  "public",
  "return",
  "short",
  "static",
  "strictfp",
  "super",
  "switch",
  "synchronized",
  "this",
  "throw",
  "throws",
  "transient",
  "try",
  "void",
  "volatile",
  "while",
  "true",
  "false",
  "null",
]);

function sanitizeAndroidPackage(value: string) {
  const output = value
    .replace(/[^a-zA-Z0-9_.]/g, "")
    .replace(/\.+/g, ".")
    .replace(/^\.|\.$/g, "");
  return (output || "app")
    .split(".")
    .map((segment) => {
      const valid = /^[a-zA-Z]/.test(segment) ? segment : `x${segment}`;
      return reservedAndroidSegments.has(valid) ? `x${valid}` : valid;
    })
    .join(".");
}

function sanitizeIosBundleIdentifier(value: string) {
  return value.replace(/(^[^a-zA-Z.-]|[^a-zA-Z0-9-.])/g, "-");
}

Handlebars.registerHelper("appId", (projectName: string, platform: "ios" | "android") => {
  const id = `com.anonymous.${projectName}`;
  return platform === "android" ? sanitizeAndroidPackage(id) : sanitizeIosBundleIdentifier(id);
});
Handlebars.registerHelper(
  "usesAlchemyDatabase",
  (backend, dbSetup, webDeploy, serverDeploy, dbSetupOptions) =>
    usesAlchemyManagedDatabase({ backend, dbSetup, webDeploy, serverDeploy, dbSetupOptions }),
);
// "instrumentation" | "cloudflare" | "hooks": where the SvelteKit server SDK starts.
Handlebars.registerHelper("svelteSentryServerSetup", (webDeploy, addons) =>
  getSvelteKitSentryServerSetup({
    webDeploy,
    addons: Array.isArray(addons) ? addons : [],
  }),
);
// "preload" | "inline" | "cloudflare" | "none": how Sentry instruments the standalone API server.
Handlebars.registerHelper("sentryServerSetup", (addons, backend, runtime, serverDeploy) =>
  getSentryServerSetup({
    addons: Array.isArray(addons) ? addons : [],
    backend,
    runtime,
    serverDeploy,
  }),
);
// Vercel Services pass the original request path to the server service, so a
// server deployed alongside its web app serves the public /api paths directly
Handlebars.registerHelper("apiPrefix", (webDeploy, serverDeploy) =>
  webDeploy === "vercel" && serverDeploy === "vercel" ? "/api" : "",
);
Handlebars.registerHelper(
  "usesRequestScopedCloudflareEnv",
  (backend, webDeploy, frontend) =>
    backend === "self" &&
    webDeploy === "cloudflare" &&
    Array.isArray(frontend) &&
    (frontend.includes("nuxt") || frontend.includes("svelte")),
);

// Whether an API createContext awaits anything: a session lookup, an async Clerk
// check, or a Workers database binding. Without one it is a plain function.
Handlebars.registerHelper(
  "contextAwaits",
  (auth, database, runtime, serverDeploy, backend, webDeploy) =>
    auth === "better-auth" ||
    (auth === "clerk" && backend !== "express" && backend !== "fastify") ||
    (database !== "none" &&
      (runtime === "workers" ||
        serverDeploy === "cloudflare" ||
        (backend === "self" && webDeploy === "cloudflare"))),
);

for (const [name, spec] of Object.entries(PRECOMPILED_PARTIALS)) {
  Handlebars.registerPartial(name, Handlebars.template(spec));
}

// Docker build partials (turbo prune + production-only runtime) used by generated Dockerfiles.
const dockerEnvSecrets =
  "--mount=type=secret,id=web_env,target=/app/apps/web/.env.local --mount=type=secret,id=server_env,target=/app/apps/server/.env.local";

// `{{> dockerPrune target="web"}}`: a stage holding `out/json` (manifests and the pruned
// lockfile) and `out/full` (sources) for one app and the workspace packages it uses.
Handlebars.registerPartial(
  "dockerPrune",
  `# Keep only {{target}} and the workspace packages it uses, so dependency installs stay
# cached until one of their package.json files or the lockfile changes.
FROM node:26-slim AS prune
WORKDIR /app
COPY . .
# Installing runs \`varlock codegen\`, which reads the app schemas, so they ship with the manifests.
RUN --mount=type=cache,target=/root/.npm npx --yes turbo@2 prune {{target}} --docker \\
  && find . -mindepth 3 -maxdepth 3 -name .env.schema -not -path "./out/*" -exec cp --parents {} out/json/ \\;
`,
);

Handlebars.registerPartial(
  "dockerInstall",
  `{{#if (eq packageManager "bun")}}
RUN ${dockerEnvSecrets} --mount=type=cache,target=/root/.bun/install/cache bun install --frozen-lockfile
{{else if (eq packageManager "pnpm")}}
RUN ${dockerEnvSecrets} --mount=type=cache,target=/pnpm-store pnpm install --frozen-lockfile --store-dir /pnpm-store
{{else}}
RUN ${dockerEnvSecrets} --mount=type=cache,target=/root/.npm npm ci
{{/if}}
`,
);

Handlebars.registerPartial(
  "dockerProdInstall",
  `{{#if (eq packageManager "bun")}}
RUN --mount=type=cache,target=/root/.bun/install/cache bun install --production --frozen-lockfile --ignore-scripts
{{else if (eq packageManager "pnpm")}}
RUN --mount=type=cache,target=/pnpm-store pnpm install --prod --frozen-lockfile --ignore-scripts --store-dir /pnpm-store
{{else}}
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --ignore-scripts
{{/if}}
`,
);

// For bundled server output (Next standalone, Nitro): the runtime only needs the Varlock CLI,
// installed alone at the version the lockfile resolved for the web app.
Handlebars.registerPartial(
  "dockerVarlockCli",
  `# The server bundle carries its own dependencies; startup only needs the Varlock CLI
RUN --mount=type=cache,target=/root/.npm cd apps/web && npm install --prefix /varlock --omit=dev --no-save --no-package-lock \\
  "varlock@$(node -p 'require(require("fs").existsSync("node_modules/varlock") ? "./node_modules/varlock/package.json" : "../../node_modules/varlock/package.json").version')"
`,
);

// The Prisma client is gitignored, so the pruned sources never include it.
Handlebars.registerPartial(
  "dockerPrismaGenerate",
  `{{#if (eq orm "prisma")}}
RUN ${dockerEnvSecrets} if [ -d packages/db ]; then cd packages/db && {{packageManager}} run db:generate; fi
{{/if}}
`,
);

export function processTemplateString(
  content: string,
  context: ProjectConfig,
  templatePath?: string,
): string {
  if (!content.includes("{{")) return content;
  const prepared = templatePath ? PRECOMPILED_TEMPLATES.get(templatePath) : undefined;
  if (prepared?.[0] === content) return Handlebars.template(prepared[1])(context);
  return Handlebars.compile(content)(context, { partials: templatePartials });
}

export function isBinaryFile(filePath: string): boolean {
  return isBinaryPath(filePath);
}

export function transformFilename(filename: string): string {
  let result = filename.endsWith(".hbs") ? filename.slice(0, -4) : filename;

  const basename = result.split("/").pop() || result;
  if (basename === "_gitignore") result = result.replace(/_gitignore$/, ".gitignore");
  else if (basename === "_gitattributes")
    result = result.replace(/_gitattributes$/, ".gitattributes");
  else if (basename === "_editorconfig") result = result.replace(/_editorconfig$/, ".editorconfig");
  else if (basename === "_npmrc") result = result.replace(/_npmrc$/, ".npmrc");
  else if (basename === "_dockerignore") result = result.replace(/_dockerignore$/, ".dockerignore");
  else if (basename === "_vercelignore") result = result.replace(/_vercelignore$/, ".vercelignore");

  return result;
}

export function processFileContent(
  filePath: string,
  content: string,
  context: ProjectConfig,
): string {
  if (isBinaryFile(filePath)) return "[Binary file]";

  const originalPath = filePath.endsWith(".hbs") ? filePath : filePath + ".hbs";
  if (filePath !== originalPath || filePath.includes(".hbs")) {
    try {
      return processTemplateString(content, context);
    } catch (error) {
      console.warn(`Template processing failed for ${filePath}:`, error);
      return content;
    }
  }

  return content;
}

export { Handlebars };
