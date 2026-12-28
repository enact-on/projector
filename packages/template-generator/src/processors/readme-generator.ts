import {
  AUTH_EMAIL_ADDONS,
  BETTER_AUTH_PLUGIN_ADDONS,
  I18N_LIBRARY_META,
  getI18nIntegrations,
  getLocalD1Owner,
  getAiAgentHost,
  getSentryServerSetup,
  isAlchemyDeployTarget,
  ONESIGNAL_NATIVE_FRONTENDS,
  TELEMETRY_WEB_FRONTENDS,
  usesAlchemyManagedDatabase,
  usesTursoDevServer,
  validateI18nCompatibility,
  type ProjectConfig,
} from "@better-t-stack/types";

import type { VirtualFileSystem } from "../core/virtual-fs";
import { getDbScriptSupport } from "../utils/db-scripts";
import { isDatabaseConsumedByDocker } from "../utils/docker-database";
import { hasI18n } from "../utils/i18n";
import { projectorCommand } from "../utils/projector-cli";
import { bootstrapReadmeSection, hasBootstrap, verifyFreshReadmeLine } from "./bootstrap";
import { hasBundleAnalyzeScript } from "./bundle-analysis";
import { sharedRegistrableParent } from "./i18n/routing";
import { getPortlessNames } from "./portless";
import {
  generateGoLiveSection,
  generateOptionalSettingsSection,
  generateQualityGatesSection,
} from "./readme-sections";

function getDesktopStaticBuildNote(frontend: ProjectConfig["frontend"]): string {
  const staticBuildFrontends = new Map([
    ["tanstack-start", "TanStack Start"],
    ["next", "Next.js"],
    ["nuxt", "Nuxt"],
    ["svelte", "SvelteKit"],
    ["astro", "Astro"],
  ]);

  const staticBuildFrontend = frontend.find((value) => staticBuildFrontends.has(value));
  if (!staticBuildFrontend) {
    return "";
  }

  return `Desktop builds package static web assets. ${staticBuildFrontends.get(
    staticBuildFrontend,
  )} needs a static/export build configuration before desktop packaging will work.`;
}

function getClerkQuickstartUrl(frontend: ProjectConfig["frontend"]): string {
  if (frontend.includes("next")) return "https://clerk.com/docs/nextjs/getting-started/quickstart";
  if (frontend.includes("react-router")) {
    return "https://clerk.com/docs/react-router/getting-started/quickstart";
  }
  if (frontend.includes("tanstack-start")) {
    return "https://clerk.com/docs/tanstack-react-start/getting-started/quickstart";
  }
  if (frontend.includes("tanstack-router")) {
    return "https://clerk.com/docs/react/getting-started/quickstart";
  }
  if (
    frontend.includes("native-bare") ||
    frontend.includes("native-uniwind") ||
    frontend.includes("native-unistyles")
  ) {
    return "https://clerk.com/docs/expo/getting-started/quickstart";
  }

  return "https://clerk.com/docs";
}

function getClerkFrontendEnvLines(frontend: ProjectConfig["frontend"]): string[] {
  const lines: string[] = [];

  if (frontend.includes("next")) {
    lines.push("- Set `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` in `apps/web/.env`");
  }

  if (
    frontend.some((value) => ["react-router", "tanstack-router", "tanstack-start"].includes(value))
  ) {
    lines.push("- Set `VITE_CLERK_PUBLISHABLE_KEY` in `apps/web/.env`");
  }

  if (
    frontend.some((value) => ["native-bare", "native-uniwind", "native-unistyles"].includes(value))
  ) {
    lines.push("- Set `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` in `apps/native/.env`");
  }

  return lines;
}

function getClerkSetupLines(
  frontend: ProjectConfig["frontend"],
  backend: ProjectConfig["backend"],
  api: ProjectConfig["api"],
  isConvex: boolean,
): string[] {
  const lines = getClerkFrontendEnvLines(frontend);
  const hasClerkServerFrontend = frontend.some((value) =>
    ["next", "react-router", "tanstack-start"].includes(value),
  );

  if (isConvex) {
    return [
      "- Set `CLERK_JWT_ISSUER_DOMAIN` in Convex Dashboard",
      ...lines,
      ...(hasClerkServerFrontend
        ? ["- Set `CLERK_SECRET_KEY` in `apps/web/.env` for Clerk server middleware"]
        : []),
    ];
  }

  const serverEnvPath = backend === "self" ? "apps/web/.env" : "apps/server/.env";
  const needsServerSideClerkAuth = backend !== "none";
  const needsClerkBackendPublishableKey = ["express", "fastify"].includes(backend);
  const needsClerkRequestVerification =
    api !== "none" && ["self", "hono", "elysia"].includes(backend);

  if (hasClerkServerFrontend && backend === "self") {
    lines.push(
      "- Set `CLERK_SECRET_KEY` in `apps/web/.env` for Clerk server middleware and server-side Clerk auth",
    );
  } else {
    if (hasClerkServerFrontend) {
      lines.push("- Set `CLERK_SECRET_KEY` in `apps/web/.env` for Clerk server middleware");
    }

    if (needsServerSideClerkAuth) {
      lines.push(`- Set \`CLERK_SECRET_KEY\` in \`${serverEnvPath}\` for server-side Clerk auth`);
    }
  }

  if (needsClerkRequestVerification) {
    lines.push(
      `- Set \`CLERK_PUBLISHABLE_KEY\` in \`${serverEnvPath}\` for server-side Clerk request verification`,
    );
  }

  if (needsClerkBackendPublishableKey) {
    lines.push(
      `- Set \`CLERK_PUBLISHABLE_KEY\` in \`${serverEnvPath}\` for Clerk backend middleware`,
    );
  }

  return lines;
}

function hasNativeFrontend(frontend: ProjectConfig["frontend"]): boolean {
  return frontend.some((value) =>
    ["native-bare", "native-uniwind", "native-unistyles"].includes(value),
  );
}

function hasWebFrontend(frontend: ProjectConfig["frontend"]): boolean {
  return frontend.some((value) =>
    [
      "tanstack-router",
      "react-router",
      "tanstack-start",
      "next",
      "svelte",
      "nuxt",
      "solid",
      "astro",
    ].includes(value),
  );
}

export function processReadme(vfs: VirtualFileSystem, config: ProjectConfig): void {
  const scripts = vfs.readJson<{ scripts?: Record<string, string> }>("package.json")?.scripts ?? {};
  const bootstrap = hasBootstrap(vfs, config);
  let content = generateReadmeContent(config, {
    structure: generateProjectStructure(config, vfs),
    bootstrap,
    bootstrapSection: bootstrap ? bootstrapReadmeSection(config, scripts) : "",
    optionalSettings: generateOptionalSettingsSection(vfs, config),
    reference: [
      generateQualityGatesSection(config, scripts, bootstrap ? verifyFreshReadmeLine(config) : ""),
      generateGoLiveSection(vfs, config, scripts),
    ]
      .filter(Boolean)
      .join("\n"),
  });
  if (scripts["auth:generate"]) {
    content += `\n## Better Auth Schema Generation\n\nAfter changing auth plugins or schema options, run \`${config.packageManager} run auth:generate\` from the project root. The script runs the Better Auth CLI from the owning app directory, loading the auth instance from \`src/services.ts\`. Review the schema changes, then use your ORM's migration workflow to apply them.\n`;
  }
  vfs.writeFile("README.md", normalizeMarkdown(content));
}

/** One blank line between blocks and before each heading, outside code fences. */
function normalizeMarkdown(markdown: string): string {
  const out: string[] = [];
  let fenced = false;
  for (const line of markdown.split("\n")) {
    const blank = line.trim() === "";
    if (!fenced && blank && (out.length === 0 || out.at(-1) === "")) continue;
    if (!fenced && line.startsWith("#") && out.length > 0 && out.at(-1) !== "") out.push("");
    if (line.startsWith("```")) fenced = !fenced;
    out.push(blank && !fenced ? "" : line);
  }
  while (out.at(-1) === "") out.pop();
  return `${out.join("\n")}\n`;
}

interface ReadmeExtras {
  structure: string;
  bootstrap: boolean;
  bootstrapSection: string;
  optionalSettings: string;
  reference: string;
}

function generateReadmeContent(options: ProjectConfig, extras: ReadmeExtras): string {
  const {
    projectName,
    packageManager,
    database,
    auth,
    addons = [],
    orm = "drizzle",
    runtime = "bun",
    frontend = ["tanstack-router"],
    backend = "hono",
    api = "trpc",
    dbSetup,
    webDeploy,
    serverDeploy,
  } = options;

  const isConvex = backend === "convex";
  const hasReactRouter = frontend.includes("react-router");
  const hasNative = hasNativeFrontend(frontend);
  const hasReactWeb = frontend.some((f) =>
    ["tanstack-router", "react-router", "tanstack-start", "next"].includes(f),
  );
  const hasSvelte = frontend.includes("svelte");
  const hasAstro = frontend.includes("astro");
  const packageManagerRunCmd = `${packageManager} run`;
  // TanStack Router/Start, Next, Nuxt and Solid all dev on 3001; only React Router and SvelteKit use Vite's default 5173.
  const webPort = hasReactRouter || hasSvelte ? "5173" : hasAstro ? "4321" : "3001";

  const stackDescription = generateStackDescription(frontend, backend, api, isConvex);

  return `# ${projectName}

This project was created with [Projector](https://github.com/enact-on/projector) (built on [Better-T-Stack](https://github.com/AmanVarshney01/create-better-t-stack)), a modern TypeScript stack${
    stackDescription ? ` that combines ${stackDescription}` : ""
  }.

## Features

${generateFeaturesList(database, auth, addons, orm, runtime, frontend, backend, api, dbSetup)}

## Getting Started

First, install the dependencies:

\`\`\`bash
${packageManager} install
\`\`\`
${extras.bootstrapSection}${
    isConvex
      ? `
## Convex Setup

This project uses Convex as a backend. You'll need to set up Convex before running the app:

\`\`\`bash
${packageManagerRunCmd} dev:setup
\`\`\`

Follow the prompts to create a new Convex project and connect it to your application.

Copy environment variables from \`packages/backend/.env.local\` to \`apps/*/.env\`.
${
  auth === "clerk"
    ? `
### Clerk Authentication Setup

- Follow the guide: [Convex + Clerk](https://docs.convex.dev/auth/clerk)
${getClerkSetupLines(frontend, backend, api, true).join("\n")}`
    : ""
}`
      : generateDatabaseSetup(options, packageManagerRunCmd, extras.bootstrap)
  }
${
  !isConvex && auth === "clerk"
    ? `
## Clerk Authentication Setup

- Follow the guide: [Clerk Quickstart](${getClerkQuickstartUrl(frontend)})
${getClerkSetupLines(frontend, backend, api, false).join("\n")}`
    : ""
}

Then, run the development server:

\`\`\`bash
${packageManagerRunCmd} dev
\`\`\`

${generateRunningInstructions(frontend, backend, webPort, hasNative, isConvex)}
${generatePortlessSection(options)}
${generateReactUiSection(hasReactWeb, projectName)}${generateI18nSection(options, packageManagerRunCmd)}
## Environment Configuration

${
  addons.includes("varlock")
    ? `Each app owns its environment schema in \`.env.schema\`. Varlock generates \`src/env.ts\` during installation; run \`${packageManagerRunCmd} env:generate\` after changing a schema. Commit schemas, and keep secrets in ignored env files or your deployment platform.

Import the generated \`ENV\` accessor in application code. Shared database and auth packages receive configuration or initialized clients from the application. See [Varlock's monorepo guide](https://varlock.dev/guides/monorepos/).

${webDeploy === "cloudflare" || serverDeploy === "cloudflare" ? "For Cloudflare, Alchemy loads and validates deployment inputs with `varlock/auto-load` in its Node/Bun deployment process. Worker code reads native bindings; web clients use the framework's public env API through `src/env.public.ts` where needed. Alchemy supplies resource URLs and managed database credentials. In-Worker Varlock protections are deferred until an official Alchemy integration is available; see [the non-Wrangler deployment guidance](https://varlock.dev/integrations/cloudflare/#non-wrangler-deploy-tools-alchemy-sst-pulumi).\n" : ""}

Bun's automatic env loading is disabled in \`bunfig.toml\`; the framework integration or server bootstrap loads Varlock. Node deployments must include Varlock and its dependencies alongside the app schema.

Run standalone Node/Bun tools that use Varlock from the owning app directory so they load that app's schema and env files. \`env:generate\` only generates TypeScript files; it does not initialize environment values in a subsequent command.`
    : "Each app owns its environment variables. Use its `.env.example` as a reference and put local values in the ignored `.env` file. Browser values use the framework’s public env API. Supply server values through your deployment environment or the app’s env files."
}
${generateEnvCheckSection(addons, packageManagerRunCmd)}

${extras.optionalSettings}

${
  addons.includes("pwa") && hasReactRouter
    ? "\n## PWA Support with React Router\n\nVerify PWA behavior with a production build on HTTPS or localhost. Offline navigation shows a precached fallback page; server-rendered pages require a connection. Authenticated HTML and API responses are not runtime-cached.\n"
    : ""
}
${generateTelemetrySection(options)}
${generateOneSignalSection(options)}
${generateAiAgentSection(options, packageManagerRunCmd)}
${generateBetterAuthAddonsSection(options, extras.bootstrap)}
${generateExampleFeatureSection(options, packageManagerRunCmd)}
${generateDeploymentCommands(
  packageManagerRunCmd,
  webDeploy,
  serverDeploy,
  backend,
  auth,
  frontend,
  database,
  dbSetup,
  addons,
  runtime,
)}
${generateGitHooksSection(packageManagerRunCmd, addons)}${generateArchitectureSection(packageManagerRunCmd, addons, hasBundleAnalyzeScript(options))}

${extras.reference}
## Project Structure

\`\`\`
${extras.structure}
\`\`\`

## Available Scripts

${generateScriptsList(packageManagerRunCmd, options, hasNative)}
`;
}

function hasOwnKey<T extends object>(object: T, key: PropertyKey): key is keyof T {
  return Object.hasOwn(object, key);
}

function generateStackDescription(
  frontend: ProjectConfig["frontend"],
  backend: ProjectConfig["backend"],
  api: ProjectConfig["api"],
  isConvex: boolean,
): string {
  const parts: string[] = [];

  const frontendMap = {
    "tanstack-router": "React, TanStack Router",
    "react-router": "React, React Router",
    next: "Next.js",
    "tanstack-start": "React, TanStack Start",
    svelte: "SvelteKit",
    nuxt: "Nuxt",
    solid: "Solid",
    astro: "Astro",
    "native-bare": "React Native, Expo",
    "native-uniwind": "React Native, Expo",
    "native-unistyles": "React Native, Expo",
  } satisfies Record<string, string>;

  for (const fe of frontend) {
    if (hasOwnKey(frontendMap, fe)) {
      parts.push(frontendMap[fe]);
      break;
    }
  }

  if (backend !== "none") {
    parts.push((backend[0]?.toUpperCase() ?? "") + backend.slice(1));
  }

  if (!isConvex && api !== "none") {
    parts.push(api.toUpperCase());
  }

  return parts.length > 0 ? `${parts.join(", ")}, and more` : "";
}

/** Describe the selected app servers and native development-build workflow. */
function generateRunningInstructions(
  frontend: ProjectConfig["frontend"],
  backend: ProjectConfig["backend"],
  webPort: string,
  hasNative: boolean,
  isConvex: boolean,
): string {
  const instructions: string[] = [];
  const hasAppWebFrontend = hasWebFrontend(frontend);
  const isBackendSelf = backend === "self";

  if (hasAppWebFrontend) {
    const desc = isBackendSelf ? "fullstack application" : "web application";
    instructions.push(
      `Open [http://localhost:${webPort}](http://localhost:${webPort}) in your browser to see the ${desc}.`,
    );
  }

  if (hasNative) {
    instructions.push(
      "From `apps/native`, run the `ios` script for iOS or the `android` script for Android to build and launch the app. See [Expo development builds](https://docs.expo.dev/develop/development-builds/introduction/) for device setup.",
    );
  }

  if (isConvex) {
    instructions.push("Your app will connect to the Convex cloud backend automatically.");
  } else if (backend !== "none" && !isBackendSelf) {
    instructions.push("The API is running at [http://localhost:3000](http://localhost:3000).");
  }

  return instructions.join("\n");
}

function generatePortlessSection(config: ProjectConfig): string {
  if (config.portless !== true) return "";

  const { web, server } = getPortlessNames(config.projectName);
  const lines = [
    "## Portless Development",
    "",
    "This project uses Portless to serve the apps over trusted HTTPS `.localhost` domains instead of localhost ports.",
    "",
    "Trust the local certificate authority once (requires Node.js 24 or newer):",
    "",
    "```bash",
    "portless trust",
    "```",
    "",
  ];

  if (hasWebFrontend(config.frontend)) {
    lines.push(`- Web: https://${web}.localhost`);
  }

  if (config.backend !== "self" && config.backend !== "none") {
    lines.push(`- API: https://${server}.localhost`);
  }

  return `\n${lines.join("\n")}\n`;
}

function generateReactUiSection(hasReactWeb: boolean, projectName: string): string {
  if (!hasReactWeb) return "";

  return `
## UI Customization

React web apps in this stack share shadcn/ui primitives through \`packages/ui\`.

- Change design tokens and global styles in \`packages/ui/src/styles/globals.css\`
- Update shared primitives in \`packages/ui/src/components/*\`
- Adjust shadcn aliases or style config in \`packages/ui/components.json\` and \`apps/web/components.json\`

### Add more shared components

Run this from the project root to add more primitives to the shared UI package:

\`\`\`bash
npx shadcn@latest add accordion dialog popover sheet table -c packages/ui
\`\`\`

Import shared components like this:

\`\`\`tsx
import { Button } from "@${projectName}/ui/components/button"
\`\`\`

### Add app-specific blocks

If you want to add app-specific blocks instead of shared primitives, run the shadcn CLI from \`apps/web\`.
`;
}

function describeI18nRouting(config: ProjectConfig): string {
  const routing = config.i18nOptions?.routing;

  if (routing?.strategy === "prefix") {
    const prefixDefault = routing.prefixDefaultLocale
      ? " The source locale is prefixed as well."
      : "";
    return `Locale routing: **prefix**. The locale is the first URL segment (\`/fr/...\`), resolved through the shared \`localizeHref\` helper.${prefixDefault}`;
  }

  if (routing?.strategy === "domain") {
    const entries = Object.entries(routing.domains ?? {});
    const domains = entries.map(([locale, host]) => `\`${locale}\` → \`${host}\``).join(", ");
    const parent = sharedRegistrableParent(entries.map(([, host]) => host));
    const session = parent
      ? `Better Auth shares one session across the domains through \`advanced.crossSubDomainCookies\` (\`${parent}\`).`
      : "Each domain keeps its own Better Auth session; users sign in separately per domain.";
    return `Locale routing: **domain**. Each locale maps to its own host${domains ? ` (${domains})` : ""}. ${session} Register the OAuth callback URL for every domain (\`https://<host>/api/auth/callback/<provider>\`). For local preview, append \`?locale=fr\` on \`localhost\` (or use \`<locale>.<app>.localhost\` with portless).`;
  }

  return "Locale routing: **cookie**. The locale is negotiated from the `x-app-locale` header, the `locale` cookie, `Accept-Language`, then the stored or system locale.";
}

function generateI18nSection(config: ProjectConfig, packageManagerRunCmd: string): string {
  const library = config.i18n;
  if (!library || library === "none") return "";

  const meta = I18N_LIBRARY_META[library];
  const locales = config.i18nOptions?.locales ?? ["en", "es", "fr"];
  const sourceLocale = config.i18nOptions?.sourceLocale ?? "en";
  const localeList = locales.map((locale) => `\`${locale}\``).join(", ");
  const translateSkill = config.i18nOptions?.translateSkill ?? true;
  const compatibility = validateI18nCompatibility(library, config);
  const partialNotes = compatibility.isCompatible ? compatibility.warnings : [];
  const integrations = getI18nIntegrations(config, library);

  const sections = [
    "## Internationalization",
    "",
    `This project uses **${meta.label}** (${meta.keyStyle} keys, ${meta.catalogFormat} catalogs). Configured locales: ${localeList}; the source locale is \`${sourceLocale}\`.`,
    "",
    describeI18nRouting(config),
    "",
    "All surfaces share one locale package in `packages/i18n`: `config.ts` (locales and negotiation), `format.ts` (`createFormatters(locale)`), and `server.ts` (request-scoped locale). Dates, numbers, currency, relative time and lists always go through `createFormatters`, never through library formatting.",
    "",
    "### Translation workflow",
    "",
    `- \`${packageManagerRunCmd} i18n:extract\`: extract messages into the source catalogs`,
    `- \`${packageManagerRunCmd} i18n:pending --locale <locale> | --all [--limit N]\`: list pending messages as JSON`,
    `- \`${packageManagerRunCmd} i18n:apply <file>\`: validate placeholders and ICU arguments, then write translations`,
    `- \`${packageManagerRunCmd} i18n:compile\`: compile catalogs for the app runtimes (also runs before \`dev\` and \`build\`)`,
    `- \`${packageManagerRunCmd} i18n:check\`: fail on missing or invalid entries; \`I18N_CHECK_ALLOW_MISSING=1\` relaxes it during development`,
    `- \`${packageManagerRunCmd} i18n:export\`: write the normalized catalog (\`dist/catalog.json\`) for JS tooling`,
    "",
  ];

  if (translateSkill) {
    sections.push(
      "Translations are agent-driven: pass `i18n:pending` output to the `i18n-translate` skill in `.agents/skills/`, which translates in batches through `i18n:apply` and `i18n:check`.",
      "",
    );
  }

  if (integrations.length > 0) {
    sections.push(
      `Also sets up: ${integrations.map((integration) => integration.label).join(", ")}.`,
      "",
    );
  }

  if (partialNotes.length > 0) {
    sections.push("Partial support notes:", ...partialNotes.map((note) => `- ${note}`), "");
  }

  return `\n${sections.join("\n")}`;
}

/** The names of the workspaces the project has in `apps` or `packages`. */
function workspaceNames(vfs: VirtualFileSystem, root: "apps" | "packages"): string[] {
  const names = new Set<string>();
  for (const file of vfs.getAllFiles()) {
    const name = new RegExp(`^${root}/([^/]+)/`, "u").exec(file)?.[1];
    if (name) names.add(name);
  }
  return [...names].sort();
}

const WEB_FRAMEWORK_NAMES = {
  "tanstack-router": "React + TanStack Router",
  "react-router": "React + React Router",
  next: "Next.js",
  "tanstack-start": "React + TanStack Start",
  svelte: "SvelteKit",
  nuxt: "Nuxt",
  solid: "Solid",
  astro: "Astro",
} satisfies Record<string, string>;

function webFrameworkName(frontend: ProjectConfig["frontend"]): string {
  for (const value of frontend)
    if (hasOwnKey(WEB_FRAMEWORK_NAMES, value)) return WEB_FRAMEWORK_NAMES[value];
  return "";
}

function backendName(backend: string, api: ProjectConfig["api"]): string {
  const name = (backend[0]?.toUpperCase() ?? "") + backend.slice(1);
  return api === "none" ? name : `${name}, ${api.toUpperCase()}`;
}

/** What each app is for, by directory name; the apps after the first of a kind included. */
function appDescriptions(config: ProjectConfig): Map<string, string> {
  const { frontend, backend, api } = config;
  const webKind = backend === "self" ? "Fullstack application" : "Frontend application";
  const descriptions = new Map([
    ["web", `${webKind} (${webFrameworkName(frontend)})`],
    ["native", "Mobile application (React Native, Expo)"],
    ["docs", "Documentation site (Astro Starlight)"],
    ["server", `Backend API (${backendName(backend, api)})`],
  ]);
  for (const app of config.extraApps ?? []) {
    if (app.kind === "frontend") {
      descriptions.set(app.name, `Frontend application (${webFrameworkName([app.frontend])})`);
    } else if (app.kind === "mobile") {
      descriptions.set(app.name, "Mobile application (React Native, Expo)");
    } else {
      descriptions.set(app.name, `Backend API (${backendName(app.backend, api)})`);
    }
  }
  return descriptions;
}

const PACKAGE_DESCRIPTIONS = new Map([
  ["api", "API layer / business logic"],
  ["auth", "Authentication configuration & logic"],
  ["backend", "Convex backend functions and schema"],
  ["config", "Shared TypeScript configuration"],
  ["db", "Database schema & queries"],
  ["email", "Email templates and sending"],
  ["i18n", "Shared locale configuration and Intl formatters"],
  ["infra", "Cloud resources and deployment (Alchemy)"],
  ["ui", "Shared shadcn/ui components and styles"],
]);

function treeRows(names: string[], descriptions: Map<string, string>): string[] {
  return names.map((name, index) => {
    const branch = index === names.length - 1 ? "└──" : "├──";
    const description = descriptions.get(name);
    const label = `${name}/`;
    return `│   ${branch} ${description ? `${label.padEnd(12)} # ${description}` : label}`;
  });
}

function generateProjectStructure(config: ProjectConfig, vfs: VirtualFileSystem): string {
  const apps = [
    ...workspaceNames(vfs, "apps"),
    ...(config.extraApps ?? []).map((app) => app.name),
  ].sort();
  const packages = workspaceNames(vfs, "packages");
  return [
    `${config.projectName}/`,
    ...(apps.length > 0
      ? ["├── apps/", ...treeRows([...new Set(apps)], appDescriptions(config))]
      : []),
    ...(packages.length > 0 ? ["├── packages/", ...treeRows(packages, PACKAGE_DESCRIPTIONS)] : []),
  ].join("\n");
}

function generateFeaturesList(
  database: ProjectConfig["database"],
  auth: ProjectConfig["auth"],
  addons: ProjectConfig["addons"],
  orm: ProjectConfig["orm"],
  runtime: ProjectConfig["runtime"],
  frontend: ProjectConfig["frontend"],
  backend: ProjectConfig["backend"],
  api: ProjectConfig["api"],
  dbSetup: ProjectConfig["dbSetup"],
): string {
  const isConvex = backend === "convex";
  const hasNative = hasNativeFrontend(frontend);
  const hasAppWebFrontend = hasWebFrontend(frontend);
  const hasReactWeb = frontend.some((f) =>
    ["tanstack-router", "react-router", "tanstack-start", "next"].includes(f),
  );
  const usesTailwind = hasAppWebFrontend || frontend.includes("native-uniwind");

  const features = ["- **TypeScript** - For type safety and improved developer experience"];

  const frontendFeatures = {
    "tanstack-router": "- **TanStack Router** - File-based routing with full type safety",
    "react-router": "- **React Router** - Declarative routing for React",
    next: "- **Next.js** - Full-stack React framework",
    "tanstack-start": "- **TanStack Start** - SSR framework with TanStack Router",
    svelte: "- **SvelteKit** - Web framework for building Svelte apps",
    nuxt: "- **Nuxt** - The Intuitive Vue Framework",
    solid: "- **Solid** - Solid application with file-based routing and SSR",
    astro: "- **Astro** - The web framework for content-driven websites",
  } satisfies Record<string, string>;

  for (const fe of frontend) {
    if (hasOwnKey(frontendFeatures, fe)) {
      features.push(frontendFeatures[fe]);
      break;
    }
  }

  if (hasNative) {
    features.push(
      "- **React Native** - Build mobile apps using React",
      "- **Expo** - Tools for React Native development",
    );
  }

  if (usesTailwind) {
    features.push("- **TailwindCSS** - Utility-first CSS for rapid UI development");
  }

  if (hasReactWeb) {
    features.push("- **Shared UI package** - shadcn/ui primitives live in `packages/ui`");
  }

  const backendFeatures = {
    convex: "- **Convex** - Reactive backend-as-a-service platform",
    hono: "- **Hono** - Lightweight, performant server framework",
    express: "- **Express** - Fast, unopinionated web framework",
    fastify: "- **Fastify** - Fast, low-overhead web framework",
    elysia: "- **Elysia** - Type-safe, high-performance framework",
    nitro: "- **Nitro** - Portable, file-routed server framework",
  } satisfies Record<string, string>;

  if (hasOwnKey(backendFeatures, backend)) {
    features.push(backendFeatures[backend]);
  }

  if (!isConvex && api === "trpc") {
    features.push("- **tRPC** - End-to-end type-safe APIs");
  } else if (!isConvex && api === "orpc") {
    features.push("- **oRPC** - End-to-end type-safe APIs with OpenAPI integration");
  }

  if (!isConvex && backend !== "none" && runtime !== "none") {
    const runtimeName = runtime === "bun" ? "Bun" : runtime === "node" ? "Node.js" : runtime;
    features.push(`- **${runtimeName}** - Runtime environment`);
  }

  if (database !== "none" && !isConvex) {
    const ormNames = {
      drizzle: "Drizzle",
      prisma: "Prisma",
      mongoose: "Mongoose",
    } satisfies Record<string, string>;
    const dbNames = {
      sqlite: dbSetup === "d1" ? "Cloudflare D1" : "SQLite/Turso",
      postgres: "PostgreSQL",
      mysql: "MySQL",
      mongodb: "MongoDB",
    } satisfies Record<string, string>;
    const ormName = hasOwnKey(ormNames, orm) ? ormNames[orm] : "ORM";
    const dbName = hasOwnKey(dbNames, database) ? dbNames[database] : "Database";
    features.push(`- **${ormName}** - TypeScript-first ORM`, `- **${dbName}** - Database engine`);
  }

  if (auth !== "none") {
    const authLabel = auth === "clerk" ? "Clerk" : "Better-Auth";
    features.push(`- **Authentication** - ${authLabel}`);
  }

  const addonFeatures = {
    pwa: "- **PWA** - Progressive Web App support",
    tauri: "- **Tauri** - Build native desktop applications",
    electrobun: "- **Electrobun** - Lightweight desktop shell for web frontends",
    biome: "- **Biome** - Linting and formatting",
    oxlint: "- **Oxlint** - Oxlint + Oxfmt (linting & formatting)",
    eslint: "- **ESLint + Prettier** - Linting and formatting (oxlint, Vite+, or Biome preferred)",
    husky: "- **Husky** - Git hooks for code quality",
    starlight: "- **Starlight** - Documentation site with Astro",
    turborepo: "- **Turborepo** - Optimized monorepo build system",
    nx: "- **Nx** - Smart monorepo task orchestration and caching",
    vitest: "- **Vitest** - Unit and component tests with coverage",
    playwright: "- **Playwright** - Browser end-to-end tests",
    stryker:
      "- **Stryker** - Weekly mutation testing of the API package, reported in a pull request",
    "vite-plus":
      "- **Vite+** - Unified Vite toolchain, workspace task runner, linting, and formatting",
    turnstile: "- **Cloudflare Turnstile** - CAPTCHA on Better Auth sign-in/sign-up",
    sentry: "- **Sentry** - Error monitoring, tracing, and session replay",
    posthog: "- **PostHog** - Product analytics, session recording, and feature flags",
    "strict-hooks": "- **Strict hooks** - Types checked on commit, affected checks on push",
    commitlint: "- **commitlint** - Conventional Commits checked on every commit message",
    boundaries: "- **JS Boundaries** - Architecture rules between apps, packages and layers",
    "dependency-cruiser":
      "- **dependency-cruiser** - Circular, missing and undeclared imports caught per workspace",
    knip: "- **Knip** - Unused files, exports and dependencies reported across the monorepo",
    "anti-slop":
      "- **Anti-slop rules** - Oxlint rules against type casts, unknown inputs and widened types",
    stylelint: "- **Stylelint** - Strict CSS rules that keep stylesheets on the design tokens",
    "bundle-analyzer":
      "- **Bundle Analyzer** - Client bundle treemaps and a size budget for the web app",
    "env-check": "- **Env check** - `.env` files linted against each app's Zod spec",
    onesignal: "- **OneSignal** - Web and mobile push notifications",
    mastra: "- **Mastra** - TypeScript AI agent framework with a Gemini agent and Studio",
    "assistant-ui": "- **assistant-ui** - Chat page built from assistant-ui primitives",
    copilotkit: "- **CopilotKit** - Chat page and runtime endpoint over AG-UI",
    recaptcha:
      "- **Google reCAPTCHA** - CAPTCHA on Better Auth sign-in, sign-up, and password reset",
    "auth-organization":
      "- **Organizations** - Multi-tenant teams with roles, invitations, and per-plan limits",
    "auth-admin": "- **Admin** - User roles, bans, and impersonation",
    "auth-two-factor":
      "- **Two-factor authentication** - TOTP authenticator apps with backup codes",
    "auth-passkey": "- **Passkeys** - WebAuthn sign-in",
    "auth-magic-link": "- **Magic links** - Passwordless sign-in by email",
    "auth-email-otp": "- **Email OTP** - One-time sign-in codes by email",
    "auth-social": "- **Social sign-in** - Google and GitHub OAuth",
    "auth-emails": "- **Auth emails** - Email verification and password reset",
  } satisfies Record<string, string>;

  for (const addon of addons) {
    if (hasOwnKey(addonFeatures, addon)) {
      features.push(addonFeatures[addon]);
    }
  }

  return features.join("\n");
}

function publicEnvPrefix(frontend: ProjectConfig["frontend"]): string {
  if (frontend.includes("next")) return "NEXT_PUBLIC_";
  if (frontend.includes("nuxt")) return "NUXT_PUBLIC_";
  if (frontend.includes("svelte") || frontend.includes("astro")) return "PUBLIC_";
  return "VITE_";
}

function generateTelemetrySection(config: ProjectConfig): string {
  const { addons, frontend, backend } = config;
  const hasSentry = addons.includes("sentry");
  const hasPosthog = addons.includes("posthog");
  if (!hasSentry && !hasPosthog) return "";

  const prefix = publicEnvPrefix(frontend);
  const lines = ["## Monitoring and Analytics", ""];

  if (hasSentry) {
    const serverSetup = getSentryServerSetup(config);
    const uploadsSourceMaps = frontend.some((f) => ["next", "nuxt", "svelte", "astro"].includes(f));
    // TanStack Start gets a server entry only on Cloudflare (src/server.ts).
    const serverSdkFrontends = frontend.filter(
      (f) =>
        ["next", "nuxt", "svelte", "astro"].includes(f) ||
        (f === "tanstack-start" && config.webDeploy === "cloudflare"),
    );
    lines.push(
      "### Sentry",
      "",
      `- Create a project at [sentry.io](https://sentry.io) and set \`${prefix}SENTRY_DSN\` in \`apps/web/.env\`. Sentry stays disabled while it is empty.`,
    );
    if (serverSetup !== "none") {
      const serverEntry =
        serverSetup === "preload" ? "apps/server/src/instrument.ts" : "apps/server/src/index.ts";
      lines.push(
        `- Set \`SENTRY_DSN\` in \`apps/server/.env\` to report API server errors (\`${serverEntry}\`).${serverSetup === "cloudflare" ? " Alchemy deploys it as a Worker binding." : ""}`,
      );
    } else if (backend !== "self" && backend !== "none" && backend !== "convex") {
      lines.push(
        "- The API server is not instrumented for this runtime or deploy target yet; only the web app reports to Sentry.",
      );
    }
    if (backend === "self" && serverSdkFrontends.length === 0) {
      lines.push(
        "- Server routes are not instrumented for this frontend yet; the browser reports to Sentry.",
      );
    }
    if (config.webDeploy === "cloudflare" && serverSdkFrontends.length > 0) {
      lines.push(
        "- On Cloudflare, the server SDK runs inside the Worker through `@sentry/cloudflare`.",
      );
    }
    if (uploadsSourceMaps) {
      lines.push(
        "- To upload source maps on production builds, set `SENTRY_ORG`, `SENTRY_PROJECT`, and `SENTRY_AUTH_TOKEN` in your build environment (CI or deploy platform). Builds skip the upload when they are missing.",
      );
    } else {
      lines.push(
        "- To upload source maps, run `npx @sentry/wizard@latest -i sourcemaps` in `apps/web`.",
      );
    }
    lines.push("");
  }

  if (hasPosthog) {
    lines.push(
      "### PostHog",
      "",
      `- Create a project at [posthog.com](https://posthog.com) and set \`${prefix}POSTHOG_PROJECT_TOKEN\` in \`apps/web/.env\`. PostHog stays disabled while it is empty.`,
      `- \`${prefix}POSTHOG_HOST\` defaults to the US cloud (\`https://us.i.posthog.com\`); use \`https://eu.i.posthog.com\` for the EU cloud.`,
      "",
    );
  }

  return lines.join("\n");
}

function generateOneSignalSection(config: ProjectConfig): string {
  const { addons, frontend, auth } = config;
  if (!addons.includes("onesignal")) return "";

  const hasWeb = frontend.some((f) => TELEMETRY_WEB_FRONTENDS.includes(f));
  const hasNative = frontend.some((f) => ONESIGNAL_NATIVE_FRONTENDS.includes(f));
  const lines = [
    "## Push Notifications",
    "",
    "Create an app at [onesignal.com](https://onesignal.com) and set its App ID. OneSignal stays disabled while it is empty.",
    "",
  ];

  if (hasWeb) {
    const workerDir = frontend.includes("svelte") ? "static" : "public";
    lines.push(
      "### Web",
      "",
      `- Set \`${publicEnvPrefix(frontend)}ONESIGNAL_APP_ID\` in \`apps/web/.env\`, and add your site URL to the app's Web platform in the OneSignal dashboard.`,
      `- \`apps/web/${workerDir}/OneSignalSDKWorker.js\` is OneSignal's service worker and must stay at the site root.`,
      "- Browsers only show the permission prompt after a user action. Configure a slidedown prompt in the OneSignal dashboard, or call `OneSignal.Slidedown.promptPush()` from a button.",
      "- The PWA addon is not available with OneSignal because both register a service worker at the site root.",
      "",
    );
  }

  if (hasNative) {
    lines.push(
      "### Mobile",
      "",
      "- Set `EXPO_PUBLIC_ONESIGNAL_APP_ID` in `apps/native/.env`.",
      "- OneSignal needs native code, so it runs in a development build (`npx expo run:android`, `npx expo run:ios`, or EAS Build). It stays off in Expo Go.",
      '- `app.json` sets the OneSignal plugin to `mode: "development"`. Change it to `"production"` for App Store and TestFlight builds.',
      "- Configure your Android (FCM) and iOS (APNs) credentials in the OneSignal dashboard.",
      "",
    );
  }

  if (auth !== "none") {
    lines.push(
      "### Users",
      "",
      "- Signed-in users are linked to OneSignal with their user ID as the `external_id`, so your backend can target them through OneSignal's REST API. Signing out unlinks the device.",
    );
    if (addons.includes("posthog") && hasWeb) {
      lines.push("- The same user ID identifies them in PostHog, and signing out resets PostHog.");
    }
    lines.push("");
  }

  return lines.join("\n");
}

function generateAiAgentSection(config: ProjectConfig, runCmd: string): string {
  const host = getAiAgentHost(config);
  if (host === "none") return "";
  const { addons } = config;
  const app = host === "server" ? "apps/server" : "apps/web";
  // Matches the Hono template's apiPrefix helper: Vercel-to-Vercel deploys mount routes under /api.
  const routePrefix =
    host === "web" || (config.webDeploy === "vercel" && config.serverDeploy === "vercel")
      ? "/api"
      : "";
  const hasMastra = addons.includes("mastra");
  const engine = hasMastra ? "the Mastra assistant agent" : "Gemini through the AI SDK";

  const lines = [
    "## AI Agent",
    "",
    `- Set \`GOOGLE_GENERATIVE_AI_API_KEY\` in \`${app}/.env\` ([get a key](https://aistudio.google.com/apikey)).`,
  ];
  if (hasMastra) {
    lines.push(
      `- The agent lives in \`${app}/src/mastra\`. Add agents, tools, and workflows there and register them in \`src/mastra/index.ts\`.`,
      `- Mastra Studio: \`cd ${app} && ${runCmd} mastra:dev\` opens a local playground for your agents.`,
      "- Mastra stores threads, memory and traces in its own libSQL database (`mastra.db` at the repository root by default). In production, set `MASTRA_DATABASE_URL` to a Turso/libSQL URL or an absolute file path.",
    );
    if (config.auth === "better-auth") {
      lines.push(
        "- Conversation memory is scoped to the signed-in user: each chat thread belongs to the user who started it.",
      );
    }
  }
  if (hasMastra || addons.includes("assistant-ui")) {
    lines.push(
      `- \`POST ${routePrefix}/chat\` streams ${engine} as an AI SDK UI message stream (\`${app}/src/ai/chat.ts\`).`,
    );
  }
  if (addons.includes("assistant-ui")) {
    lines.push(
      "- `/assistant` renders the chat with [assistant-ui](https://www.assistant-ui.com) primitives (`apps/web/src/components/assistant-thread.tsx`).",
    );
  }
  if (addons.includes("copilotkit")) {
    lines.push(
      `- \`${routePrefix}/copilotkit\` serves the CopilotKit runtime with ${hasMastra ? "your Mastra agents over AG-UI" : "CopilotKit's built-in Gemini agent"} (\`${app}/src/ai/copilotkit.ts\`); \`/copilot\` renders [CopilotKit](https://docs.copilotkit.ai)'s chat.`,
    );
  }
  lines.push("");
  return lines.join("\n");
}

function generateDatabaseSetup(
  config: ProjectConfig,
  packageManagerRunCmd: string,
  bootstrap: boolean,
): string {
  const { database, orm, dbSetup, backend } = config;
  if (database === "none") return "";

  const isBackendSelf = backend === "self";
  const envPath = isBackendSelf ? "apps/web/.env" : "apps/server/.env";
  const ormLabels = {
    drizzle: "Drizzle ORM",
    prisma: "Prisma",
    mongoose: "Mongoose",
    none: "ORM",
  } satisfies Record<ProjectConfig["orm"], string>;
  const ormDesc = orm === "none" ? "" : ` with ${ormLabels[orm] || orm}`;
  const dbSupport = getDbScriptSupport(config);
  const isD1Alchemy = dbSupport.isD1Alchemy;
  const isAlchemyManagedDatabase = usesAlchemyManagedDatabase(config);

  let setup = "## Database Setup\n\n";

  if (orm === "prisma" && !isD1Alchemy) {
    setup += `Generate the Prisma client before development, typechecking, or building, including in CI and deployment builds. Run this again after changing the Prisma schema:\n
\`\`\`bash
${packageManagerRunCmd} db:generate
\`\`\`\n\n`;
  }

  if (isAlchemyManagedDatabase) {
    const provider =
      dbSetup === "prisma-postgres"
        ? "Prisma Postgres"
        : dbSetup === "planetscale"
          ? "PlanetScale"
          : dbSetup === "aurora"
            ? "Aurora Serverless V2"
            : "Neon";
    const migrationWorkflow =
      orm === "prisma"
        ? `The scaffold includes an initial Prisma migration when generated models need one. Create and commit later migrations with \`${packageManagerRunCmd} db:migrate\`; deployment applies checked-in migrations with \`prisma migrate deploy\`.`
        : `Generate and commit migration SQL with \`${packageManagerRunCmd} db:generate\`. Deployment applies checked-in migrations after provisioning the database.`;
    const costNote =
      dbSetup === "planetscale"
        ? "\n\nThe generated PlanetScale resource uses the `PS_DEV` size. PlanetScale may charge for this database; adjust `clusterSize` in `packages/infra/alchemy.run.ts` before deployment if needed."
        : dbSetup === "aurora"
          ? "\n\nAurora Serverless V2 bills per ACU-hour and keeps a 0.5 ACU minimum while idle. The generated network also creates a NAT gateway, and a Fargate server deployment adds an Application Load Balancer — both bill hourly even without traffic. Run `destroy` when the stage is no longer needed to stop these charges."
          : "";

    return `${setup}Alchemy provisions ${provider}, passes its connection credentials directly to the deployed application, and manages database deployment in the same stack as the consuming app. You do not need to copy a hosted \`DATABASE_URL\` into the app environment.

${migrationWorkflow}${costNote}
`;
  }

  if (isD1Alchemy) {
    const steps: string[] = [];

    if (dbSupport.hasDbGenerate) {
      steps.push(
        `${steps.length + 1}. ${
          orm === "prisma" ? "Generate the Prisma client" : "Generate migration files"
        }:
\`\`\`bash
${packageManagerRunCmd} db:generate
\`\`\``,
      );
    }

    if (dbSupport.hasDbMigrate) {
      steps.push(`${steps.length + 1}. Create and apply Prisma migrations locally:
\`\`\`bash
${packageManagerRunCmd} db:migrate
\`\`\``);
    }

    if (getLocalD1Owner(config) === "wrangler") {
      steps.push(`${steps.length + 1}. Apply the migrations to the local development database:
\`\`\`bash
${packageManagerRunCmd} db:migrate:local
\`\`\`
The framework dev server uses a local D1 database (via \`apps/web/wrangler.jsonc\`); the deployed database is migrated by Alchemy during \`deploy\`.`);
    }

    return `${setup}This project uses Cloudflare D1 (SQLite)${ormDesc}.

Runtime database access uses the Cloudflare \`DB\` binding from \`packages/infra/alchemy.run.ts\`. If a local \`DATABASE_URL\` is present, it is only for database tooling.

Alchemy provisions the D1 database and applies migrations during \`deploy\`.

${steps.join("\n\n")}
`;
  }

  if (bootstrap) {
    const names = { sqlite: "SQLite", postgres: "PostgreSQL", mysql: "MySQL", mongodb: "MongoDB" };
    const name = hasOwnKey(names, database) ? names[database] : database;
    const push = dbSupport.hasDbPush
      ? ` After changing the schema, apply it again:

\`\`\`bash
${packageManagerRunCmd} db:push
\`\`\`
`
      : "\n";
    return `${setup}This project uses ${name}${ormDesc}. \`bootstrap\` connects to the database \`DATABASE_URL\` names in \`${envPath}\`${dbSupport.hasDbPush ? " and applies the schema" : ""}.${push}`;
  }

  const sqliteEnvStep = `Update your \`.env\` file in the \`${isBackendSelf ? "apps/web" : "apps/server"}\` directory with the appropriate connection details if needed.`;
  const sqliteSetup =
    dbSetup === "d1"
      ? `1. D1 local development and migrations are handled automatically by Alchemy during dev and deploy.

2. ${sqliteEnvStep}`
      : usesTursoDevServer(config)
        ? `1. Start the local SQLite database${dbSetup === "turso" ? " (optional)" : ""}:
\`\`\`bash
${packageManagerRunCmd} db:local
\`\`\`

2. ${sqliteEnvStep}`
        : `1. SQLite stores data in a local file, so no database server is needed. Applying the schema creates the file \`DATABASE_URL\` points to.

2. ${sqliteEnvStep}`;

  const dbDescriptions = {
    sqlite: `This project uses SQLite${ormDesc}.

${sqliteSetup}`,

    postgres: `This project uses PostgreSQL${ormDesc}.

1. Make sure you have a PostgreSQL database set up.
2. Update your \`${envPath}\` file with your PostgreSQL connection details.`,

    mysql: `This project uses MySQL${ormDesc}.

1. Make sure you have a MySQL database set up.
2. Update your \`${envPath}\` file with your MySQL connection details.`,

    mongodb: `This project uses MongoDB ${ormDesc.replace(" with ", "with ")}.

1. Make sure you have MongoDB set up.
2. Update your \`${envPath}\` file with your MongoDB connection URI.`,
  } satisfies Record<string, string>;

  setup += dbDescriptions[database] || "";

  if (dbSupport.hasDbPush) {
    setup += `

3. Apply the schema to your database:
\`\`\`bash
${packageManagerRunCmd} db:push
\`\`\`
`;
  }

  return setup;
}

function generateScriptsList(
  packageManagerRunCmd: string,
  config: ProjectConfig,
  hasNative: boolean,
): string {
  const { addons, backend, frontend, webDeploy, serverDeploy } = config;
  const isConvex = backend === "convex";
  const isBackendSelf = backend === "self";
  const hasWeb = frontend.some((f) =>
    [
      "tanstack-router",
      "react-router",
      "tanstack-start",
      "next",
      "nuxt",
      "svelte",
      "solid",
      "astro",
    ].includes(f),
  );
  const dbSupport = getDbScriptSupport(config);
  const hasAxiom = addons.includes("axiom");
  const hasAxiomWebRuntime =
    hasAxiom &&
    frontend.some((item) => ["next", "tanstack-start", "nuxt", "svelte", "astro"].includes(item));
  const hasAxiomServerRuntime =
    hasAxiom && ["hono", "express", "fastify", "elysia"].includes(backend);

  let scripts = `- \`${packageManagerRunCmd} dev\`: Start all applications in development mode
- \`${packageManagerRunCmd} build\`: Build all applications`;

  if (hasWeb && !hasAxiomWebRuntime) {
    scripts += `\n- \`${packageManagerRunCmd} dev:web\`: Start only the web application`;
  }

  if (isConvex) {
    scripts += `\n- \`${packageManagerRunCmd} dev:setup\`: Setup and configure your Convex project`;
  } else if (backend !== "none" && !isBackendSelf && !hasAxiomServerRuntime) {
    scripts += `\n- \`${packageManagerRunCmd} dev:server\`: Start only the server`;
  }

  scripts += `\n- \`${packageManagerRunCmd} check-types\`: Check TypeScript types across all apps`;

  if (hasNative) {
    scripts += `\n- \`${packageManagerRunCmd} dev:native\`: Start the React Native/Expo development server`;
  }

  if (dbSupport.hasDbScripts) {
    if (dbSupport.hasDbPush) {
      scripts += `\n- \`${packageManagerRunCmd} db:push\`: Push schema changes to database`;
    }
    if (dbSupport.hasDbGenerate) {
      scripts += `\n- \`${packageManagerRunCmd} db:generate\`: Generate database client/types`;
    }
    if (dbSupport.hasDbMigrate) {
      scripts += `\n- \`${packageManagerRunCmd} db:migrate\`: Run database migrations`;
    }
    scripts += `\n- \`${packageManagerRunCmd} db:migrate:deploy\`: Apply committed migrations without prompts (CI and deploys)`;
    if (dbSupport.hasDbStudio) {
      scripts += `\n- \`${packageManagerRunCmd} db:studio\`: Open database studio UI`;
    }
  }

  if (usesTursoDevServer(config) && dbSupport.hasDbScripts) {
    scripts += `\n- \`${packageManagerRunCmd} db:local\`: Start the local SQLite database`;
  }

  if (hasI18n(config)) {
    scripts += `\n- \`${packageManagerRunCmd} i18n:extract\`: Extract translation messages
- \`${packageManagerRunCmd} i18n:compile\`: Compile translation catalogs (also runs before dev/build)
- \`${packageManagerRunCmd} i18n:check\`: Fail on missing or invalid translations`;
  }

  if (addons.includes("vite-plus")) {
    const hasVitePlusNativeHooks = !addons.includes("husky") && !addons.includes("lefthook");

    scripts += `\n- \`${packageManagerRunCmd} check\`: Run Vite+ format/lint checks and workspace TypeScript checks
- \`${packageManagerRunCmd} lint\`: Run Vite+ lint checks
- \`${packageManagerRunCmd} format\`: Run Vite+ formatting
- \`${packageManagerRunCmd} staged\`: Run Vite+ checks against staged files`;

    if (hasVitePlusNativeHooks) {
      scripts += `\n- \`${packageManagerRunCmd} hooks:setup\`: Install Vite+ native Git hooks with \`vp config\``;
    }
  } else if (addons.includes("biome")) {
    scripts += `\n- \`${packageManagerRunCmd} check\`: Run Biome formatting and linting`;
  } else if (addons.includes("oxlint")) {
    scripts += `\n- \`${packageManagerRunCmd} check\`: Run Oxlint and Oxfmt`;
  } else if (addons.includes("eslint")) {
    scripts += `\n- \`${packageManagerRunCmd} check\`: Run ESLint and Prettier`;
  }

  if (addons.includes("vitest")) {
    scripts += `\n- \`${packageManagerRunCmd} test\`: Run unit tests with Vitest in every workspace
- \`${packageManagerRunCmd} test:coverage\`: Run unit tests and write coverage reports to each workspace's \`coverage/\``;
  }

  if (addons.includes("playwright")) {
    scripts += `\n- \`cd apps/web && ${packageManagerRunCmd} test:e2e:install\`: Install the Playwright browser (once)
- \`${packageManagerRunCmd} test:e2e\`: Run Playwright end-to-end tests against the web dev server, or against a production build when CI is set${config.portless ? "" : "; in a second git worktree running them at the same time, set \`E2E_PORT_OFFSET\` (for example \`100\`) so its e2e servers start on their own ports"}`;
  }

  if (addons.includes("stryker")) {
    scripts += `\n- \`${packageManagerRunCmd} test:mutation\`: Run Stryker mutation testing on \`packages/api\`
- \`${packageManagerRunCmd} test:mutation:report\`: Summarize the mutants no test caught in \`reports/mutation-summary.md\``;
  }

  if (addons.includes("pwa")) {
    scripts += `\n- \`cd apps/web && ${packageManagerRunCmd} generate-pwa-assets\`: Generate PWA assets`;
  }

  if (addons.includes("tauri")) {
    scripts += `\n- \`cd apps/web && ${packageManagerRunCmd} desktop:dev\`: Start Tauri desktop app in development
- \`cd apps/web && ${packageManagerRunCmd} desktop:build\`: Build Tauri desktop app`;
    const staticBuildNote = getDesktopStaticBuildNote(frontend);
    if (staticBuildNote) {
      scripts += `\n- Note: ${staticBuildNote}`;
    }
  }

  if (addons.includes("electrobun")) {
    scripts += `\n- \`${packageManagerRunCmd} dev:desktop\`: Start the Electrobun desktop app with HMR
- \`${packageManagerRunCmd} build:desktop\`: Build the stable Electrobun desktop app
- \`${packageManagerRunCmd} build:desktop:canary\`: Build the canary Electrobun desktop app`;
    const staticBuildNote = getDesktopStaticBuildNote(frontend);
    if (staticBuildNote) {
      scripts += `\n- Note: ${staticBuildNote}`;
    }
  }

  if (addons.includes("starlight")) {
    scripts += `\n- \`cd apps/docs && ${packageManagerRunCmd} dev\`: Start documentation site
- \`cd apps/docs && ${packageManagerRunCmd} build\`: Build documentation site`;
  }

  if (webDeploy === "docker" || serverDeploy === "docker") {
    scripts += `\n- \`${packageManagerRunCmd} docker:build\`: Build the Docker Compose images
- \`${packageManagerRunCmd} docker:up\`: Build and start the Docker Compose stack
- \`${packageManagerRunCmd} docker:logs\`: Tail logs from the Docker Compose stack
- \`${packageManagerRunCmd} docker:down\`: Stop the Docker Compose stack`;
  }

  if (webDeploy === "vercel" || serverDeploy === "vercel") {
    const v = getVercelScriptNames(webDeploy, serverDeploy);
    scripts += `\n- \`${packageManagerRunCmd} ${v.setup}\`: Link this repo to a Vercel project (first-time setup)
- \`${packageManagerRunCmd} dev:vercel\`: Run the Vercel Services dev environment locally
- \`${packageManagerRunCmd} ${v.envPreview}\`: Sync local env files to the Vercel preview environment
- \`${packageManagerRunCmd} ${v.envProduction}\`: Sync local env files to the Vercel production environment
- \`${packageManagerRunCmd} ${v.deploy}\`: Create a Vercel preview deployment
- \`${packageManagerRunCmd} ${v.deployProd}\`: Deploy to Vercel production
- \`${packageManagerRunCmd} ${v.deployCheck}\`: Dry-run a deploy to preview framework detection and included files without uploading`;
  }

  return scripts;
}

function getAlchemyTargetLabel(
  target: ProjectConfig["webDeploy"] | ProjectConfig["serverDeploy"],
): string {
  if (target === "cloudflare") return "Cloudflare";
  if (target === "prisma") return "Prisma";
  if (target === "aws") return "AWS";
  if (target === "neon") return "Neon";
  return target;
}

function generateDeploymentCommands(
  packageManagerRunCmd: string,
  webDeploy: ProjectConfig["webDeploy"],
  serverDeploy: ProjectConfig["serverDeploy"],
  backend: ProjectConfig["backend"],
  auth: ProjectConfig["auth"],
  frontend: ProjectConfig["frontend"],
  database: ProjectConfig["database"],
  dbSetup: ProjectConfig["dbSetup"],
  addons: ProjectConfig["addons"],
  runtime: ProjectConfig["runtime"],
): string {
  const hasAxiom = addons.includes("axiom");
  const hasTurnstile = addons.includes("turnstile");
  const hasAlchemyCompute = isAlchemyDeployTarget(webDeploy) || isAlchemyDeployTarget(serverDeploy);
  const hasAlchemy = hasAlchemyCompute || hasAxiom;
  const hasDocker = webDeploy === "docker" || serverDeploy === "docker";
  const hasVercel = webDeploy === "vercel" || serverDeploy === "vercel";

  if (!hasAlchemy && !hasDocker && !hasVercel) {
    return "";
  }

  const lines: string[] = ["## Deployment"];

  if (hasAlchemy) {
    const targetLabel = [
      ...(isAlchemyDeployTarget(webDeploy) ? [`web on ${getAlchemyTargetLabel(webDeploy)}`] : []),
      ...(isAlchemyDeployTarget(serverDeploy) && backend !== "self"
        ? [`server on ${getAlchemyTargetLabel(serverDeploy)}`]
        : []),
      ...(hasAxiom ? ["Axiom observability"] : []),
    ].join(" + ");
    const alchemyDeployScript =
      !hasAlchemyCompute && (hasVercel || hasDocker)
        ? "deploy:infra"
        : hasVercel
          ? isAlchemyDeployTarget(webDeploy)
            ? "deploy:web"
            : "deploy:server"
          : "deploy";
    const alchemyExec = packageManagerRunCmd.startsWith("npm")
      ? "npx"
      : packageManagerRunCmd.startsWith("pnpm")
        ? "pnpm exec"
        : "bunx";

    lines.push(
      "",
      "### Alchemy",
      "",
      `- Target: ${targetLabel}`,
      `- Configure provider accounts: \`cd packages/infra && ${alchemyExec} alchemy profile edit\``,
      `- Dev: ${packageManagerRunCmd} dev`,
      `- Deploy: ${packageManagerRunCmd} ${alchemyDeployScript}`,
      `- Destroy: ${packageManagerRunCmd} destroy`,
      "",
      "`alchemy profile edit` stores the selected Axiom, Cloudflare, Neon, PlanetScale, and/or Prisma provider profiles under `~/.alchemy`; no provider-specific setup command is required by this scaffold.",
      "",
      "Deploys are staged and default to a personal `dev_<username>` stage. For production, run the deploy with an explicit stage from `packages/infra`:",
      "",
      "```bash",
      `cd packages/infra && ${alchemyExec} alchemy deploy --stage production`,
      "```",
    );

    if (serverDeploy === "aws" && backend !== "self" && runtime !== "lambda") {
      lines.push(
        "",
        "The AWS server image installs from your lockfile (its Dockerfile runs `turbo prune` and a frozen install), so install dependencies once before your first deploy.",
      );
    }

    if (hasAxiom) {
      lines.push(
        "",
        "Alchemy creates a stage-specific Axiom dataset and a least-privilege ingest token. `dev` injects the credentials into the observed apps without writing the token to an env file.",
      );
      if (hasVercel) {
        lines.push(
          "Link the Vercel project before the Alchemy deploy. Deploy from `packages/infra` with `alchemy deploy --stage preview` or `alchemy deploy --stage production` to sync Axiom credentials to the matching Vercel environment. Personal stages do not change shared Vercel credentials.",
        );
      }
      if (hasDocker) {
        lines.push(
          "For a deployed Docker image, pass `AXIOM_API_KEY`, `AXIOM_DATASET`, and `AXIOM_EDGE_URL` through the target platform's secret manager. Local observed development runs through Alchemy with the credentials injected in memory.",
        );
      }
    }

    if (hasTurnstile) {
      lines.push(
        "",
        "Alchemy creates a Cloudflare Turnstile widget and injects its public sitekey and secret into the deployed apps. Set `TURNSTILE_DOMAINS` in `.env` to a comma-separated list of the production hostname(s) before deploying; it defaults to `localhost,127.0.0.1` and development uses Cloudflare's always-pass test keys automatically.",
      );
    }

    const hasWeb = hasWebFrontend(frontend);
    const needsCorsOrigin = backend !== "self" && isAlchemyDeployTarget(serverDeploy) && hasWeb;
    const prismaAuthTarget =
      auth === "better-auth" && backend === "self" && webDeploy === "prisma"
        ? { envPath: "apps/web/.env", label: "web" }
        : auth === "better-auth" && backend !== "self" && serverDeploy === "prisma"
          ? { envPath: "apps/server/.env", label: "server" }
          : undefined;

    if (needsCorsOrigin || prismaAuthTarget) {
      lines.push("", "### Production origins", "");
    }
    if (needsCorsOrigin) {
      lines.push(
        "- Required after the first deploy: set `CORS_ORIGIN` in `apps/server/.env` to the exact deployed web origin, such as `https://app.example.com`, then deploy the server again.",
      );
    }
    if (prismaAuthTarget) {
      lines.push(
        `- Prisma + Better Auth: after the first deploy, set \`BETTER_AUTH_URL\` in \`${prismaAuthTarget.envPath}\` to the returned ${prismaAuthTarget.label} URL, then deploy again.`,
      );
    }
  }

  if (hasDocker) {
    const targetLabel =
      webDeploy === "docker" && (serverDeploy === "docker" || backend === "self")
        ? "web + server"
        : webDeploy === "docker"
          ? "web"
          : "server";

    lines.push(
      "",
      "### Docker Compose",
      "",
      `- Target: ${targetLabel}`,
      "- Config: `docker-compose.yml` (app Dockerfiles live in `apps/*/Dockerfile`)",
      `- Build images: ${packageManagerRunCmd} docker:build`,
      `- Start: ${packageManagerRunCmd} docker:up`,
      `- Logs: ${packageManagerRunCmd} docker:logs`,
      `- Stop: ${packageManagerRunCmd} docker:down`,
      "",
      "Environment variables are read from each app's `.env` file (baked into web builds for public variables) and overridden in `docker-compose.yml` for container networking.",
      "",
      "Images install from your lockfile (each Dockerfile runs `turbo prune` and a frozen install), so install dependencies once before your first build.",
    );

    if (
      database === "sqlite" &&
      dbSetup === "none" &&
      isDatabaseConsumedByDocker({ backend, serverDeploy, webDeploy })
    ) {
      lines.push(
        "",
        `Docker Compose uses the local \`./.data/local.db\` file. Run \`${packageManagerRunCmd} db:push\` before starting the stack.`,
      );
    }

    lines.push(
      "",
      "For more details, see the guide on [Deploying with Docker Compose](https://www.better-t-stack.dev/docs/guides/docker).",
    );
  }

  if (hasVercel) {
    const vercelNames = getVercelScriptNames(webDeploy, serverDeploy);
    const targetLabel =
      webDeploy === "vercel" && (serverDeploy === "vercel" || backend === "self")
        ? "web + server"
        : webDeploy === "vercel"
          ? "web"
          : "server";

    lines.push(
      "",
      "### Vercel Services",
      "",
      `- Target: ${targetLabel}`,
      "- Config: `vercel.json`",
      `- Link the project first: ${packageManagerRunCmd} ${vercelNames.setup}`,
      `- Local Vercel dev: ${packageManagerRunCmd} dev:vercel`,
      `- Sync preview env: ${packageManagerRunCmd} ${vercelNames.envPreview}`,
      `- Sync production env: ${packageManagerRunCmd} ${vercelNames.envProduction}`,
      `- Dry-run check (no upload): ${packageManagerRunCmd} ${vercelNames.deployCheck}`,
      `- Preview deploy: ${packageManagerRunCmd} ${vercelNames.deploy}`,
      `- Production deploy: ${packageManagerRunCmd} ${vercelNames.deployProd}`,
    );

    if (webDeploy === "vercel" && serverDeploy === "vercel" && backend !== "self") {
      lines.push(
        "- Web requests under `/api/*` route to the server service, which serves those paths directly. Local server URLs include `/api` too.",
      );
    }

    lines.push(
      "Vercel Services share project environment variables, but deploys do not upload local `.env` files automatically. Link the project with `vercel link`, then run the env sync command before your first deploy (otherwise the deployment starts with no env vars), or pass one-off envs with `vercel deploy -e KEY=value`.",
      `Pass Vercel CLI flags to the env sync command directly, for example: \`${packageManagerRunCmd} ${vercelNames.envProduction} --scope your-team\`.`,
    );
    if (addons.includes("varlock") && webDeploy === "vercel" && frontend.includes("next")) {
      lines.push(
        "Next.js builds on Vercel freeze the env into the bundle, encrypted with `_VARLOCK_ENV_KEY`. The env sync command sets a fresh key for that environment, so run it before deploying.",
      );
    }
    lines.push(
      "",
      "For more details, see the guide on [Deploying to Vercel](https://www.better-t-stack.dev/docs/guides/vercel).",
    );
  }

  return `${lines.join("\n")}\n`;
}

function generateGitHooksSection(
  packageManagerRunCmd: string,
  addons: ProjectConfig["addons"],
): string {
  const hasHusky = addons.includes("husky");
  const hasLefthook = addons.includes("lefthook");
  const hasVitePlus = addons.includes("vite-plus");
  const hasVitePlusNativeHooks = hasVitePlus && !hasHusky && !hasLefthook;
  const hasLinting =
    addons.includes("biome") ||
    addons.includes("oxlint") ||
    addons.includes("eslint") ||
    hasVitePlus;

  const hasStrictHooks = addons.includes("strict-hooks");

  if (!hasHusky && !hasLinting && !addons.includes("commitlint") && !hasStrictHooks) {
    return "";
  }

  const lines: string[] = ["## Git Hooks and Formatting", ""];

  if (hasHusky) {
    lines.push(`- Initialize hooks: \`${packageManagerRunCmd} prepare\``);
  }

  if (hasVitePlusNativeHooks) {
    lines.push(
      `- Optional native Vite+ hooks: \`${packageManagerRunCmd} hooks:setup\``,
      "- Docs: [Vite+ commit hooks](https://viteplus.dev/guide/commit-hooks)",
    );
  }

  if (hasLinting) {
    lines.push(`- Run checks: \`${packageManagerRunCmd} check\``);
  }

  if (addons.includes("commitlint")) {
    lines.push(
      "- Commit messages must follow [Conventional Commits](https://www.conventionalcommits.org), for example `feat(web): add search`. The rules live in `commitlint.config.js`.",
    );
  }

  if (hasStrictHooks) {
    lines.push(
      "- A commit also checks the types. A push of a task branch checks what its changes can break; a push to a shared branch (`main`, `develop`, `staging`, `release/*`) checks everything. The branches and the checks are in `scripts/strict-hooks.ts`.",
    );
  }

  return `${lines.join("\n")}\n\n`;
}

function getVercelScriptNames(
  webDeploy: ProjectConfig["webDeploy"] | undefined,
  serverDeploy: ProjectConfig["serverDeploy"] | undefined,
) {
  const mixedCloud = isAlchemyDeployTarget(webDeploy) || isAlchemyDeployTarget(serverDeploy);
  const target = webDeploy === "vercel" ? "web" : "server";
  const deploy = mixedCloud ? `deploy:${target}` : "deploy";
  return {
    setup: "deploy:setup",
    envPreview: "env:preview",
    envProduction: "env:production",
    deploy,
    deployProd: `${deploy}:prod`,
    deployCheck: "deploy:check",
  };
}

function generateEnvCheckSection(addons: ProjectConfig["addons"], runCmd: string): string {
  if (!addons.includes("env-check")) return "";
  if (addons.includes("varlock")) {
    return `
Run \`${runCmd} env:check\` to validate every app's resolved environment against its \`.env.schema\` with \`varlock load\`.
`;
  }
  return `
### Env check

Each app declares its variables as Zod fields in \`src/env.schema.ts\`. Server code reads them through \`src/env.runtime.ts\`, which validates each variable the first time it is used.

- \`${runCmd} env:check\` lints \`.env\`, \`.env.local\` and \`.env.example\`. It reports missing, undeclared, malformed or duplicate variables, and secrets committed to \`.env.example\`.
- \`${runCmd} env:check:examples\` checks only \`.env.example\` and formatting, so it runs where \`.env\` is absent (git hooks and CI).

When you add a variable, declare it in the \`fields\` of \`src/env.schema.ts\` and add it to \`.env.example\` with an empty value.
`;
}

function generateArchitectureSection(
  runCmd: string,
  addons: ProjectConfig["addons"],
  hasAnalyze: boolean,
): string {
  const sections: string[] = [];
  if (addons.includes("dependency-cruiser")) {
    sections.push(`## Dependency Checks

\`${runCmd} lint:deps\` runs [dependency-cruiser](https://github.com/sverweij/dependency-cruiser) in every app and package, with that workspace's own \`tsconfig.json\` and \`package.json\`. It fails on:

- circular imports (type-only cycles are allowed);
- imports that do not resolve;
- packages a workspace uses without declaring them in its \`package.json\`;
- devDependencies imported by server or package code. Bundled apps may import them.

It also warns when a package is listed in more than one dependency section. The rules live in \`.dependency-cruiser.cjs\`.

`);
  }
  if (addons.includes("knip")) {
    sections.push(`## Unused Code

\`${runCmd} lint:unused\` runs [Knip](https://knip.dev) across every workspace. It fails on unused files and exports, on packages imported without being declared, and on imports that do not resolve. Unused dependencies, unused exported types and duplicate exports are reported as warnings. The configuration lives in \`knip.json\`.

`);
  }
  if (addons.includes("anti-slop")) {
    sections.push(`## Anti-slop Rules

\`${runCmd} lint:slop\` runs [Oxlint](https://oxc.rs/docs/guide/usage/linter) with the rules in \`tools/oxlint/anti-slop/\`, configured in \`.oxlintrc.anti-slop.json\`. Root \`lint\` runs it too. It fails on code that claims more about a value than it has checked:

- chained type assertions (\`as unknown as T\`), and a value widened only to be asserted back;
- runtime \`typeof\` checks, \`unknown\` parameters and type aliases that resolve to \`unknown\`: parse input where it enters the app instead;
- dictionary types whose values are \`unknown\`, \`any\`, \`object\` or \`{}\`, and annotations that throw away a value's known type;
- conditional empty-object spreads (\`...(ok ? { a } : {})\`);
- the word "shape" in names.

\`no-object-parameters\` is off: it rejects an options-object parameter, which a cap on parameter counts (ESLint's \`max-params\`) calls for. The rules come from [dmmulroy/anti-slop](https://github.com/dmmulroy/anti-slop) under the MIT licence (\`tools/oxlint/anti-slop/LICENSE\`).

`);
  }
  if (addons.includes("stylelint")) {
    sections.push(`## Stylesheet Rules

\`${runCmd} lint:css\` runs [Stylelint](https://stylelint.io) on every \`.css\` file with \`stylelint.config.mjs\`, and root \`lint\` runs it too. On top of \`stylelint-config-standard\` and Tailwind CSS v4's directives, it fails on:

- colors that are not custom properties (\`#fff\`, \`red\`, \`oklch(...)\` outside a \`--token\` definition) and font families that are not \`var(...)\`;
- \`var(--name)\` where \`--name\` is defined nowhere: not in the stylesheet, the shared UI theme (\`packages/ui/src/styles/globals.css\`, when the project has one) or Tailwind's default theme;
- \`!important\`, ID selectors, selectors with more than three compound parts or above \`0,3,1\` specificity, and nesting deeper than two levels;
- properties out of alphabetical order, and other notation the standard config settles (\`--fix\` rewrites these).

When the project has \`DESIGN.md\`, \`lint:css\` then runs \`design:check\`: every theme color needs a light and a dark value and a \`--color-<name>\` entry in \`@theme inline\`, and \`DESIGN.md\` must match \`globals.css\`.

`);
  }
  if (addons.includes("stryker")) {
    sections.push(`## Mutation Testing

[Stryker](https://stryker-mutator.io) checks that the tests of \`packages/api\` would catch real bugs. It makes small changes to the code (mutants), such as flipping a condition or removing a statement, and runs the Vitest suite against each one. A mutant that no test notices marks code that could break without a failing test.

- \`.github/workflows/mutation-testing.yml\` runs every Monday and on demand. It keeps one pull request open from the \`chore/mutation-report\` branch with \`reports/mutation-summary.md\`: the mutation score and the mutants no test caught. The full HTML report is attached to each run as the \`mutation-report\` artifact.
- A repository admin must enable **Settings > Actions > General > Allow GitHub Actions to create and approve pull requests**, or the workflow cannot open the pull request.
- Run it locally with \`${runCmd} test:mutation\`, then open \`packages/api/reports/mutation/mutation.html\`.
- Write tests until the listed mutants fail, then merge the pull request to record the new score. The score is reported, never enforced, and 100% is not the goal: some mutants change nothing observable.

`);
  }
  if (addons.includes("bundle-analyzer")) {
    // Next.js with Paraglide gets no `analyze` script: its analyzer only supports Turbopack.
    const analyze = hasAnalyze
      ? `- \`${runCmd} analyze\` builds the web app and writes a report of what its client bundle contains.\n`
      : "";
    sections.push(`## Bundle Size

${analyze}-\`${runCmd} size\` builds the web app and fails when its client JavaScript, summed over every chunk and brotli-compressed, exceeds the budget in \`apps/web/.size-limit.json\`.

The budget starts at the scaffold's size plus some headroom. Lower it as you trim the bundle, and raise it deliberately when a new dependency is worth the weight. Run \`size\` in CI to catch regressions.

`);
  }
  if (!addons.includes("boundaries")) return sections.join("");
  return `${sections.join("")}## Architecture Rules

\`${runCmd} lint:architecture\` checks imports against the rules in \`eslint.architecture.config.js\`, using [JS Boundaries](https://www.jsboundaries.dev):

- Apps never import each other, and packages never import apps.
- \`packages/ui\` and \`packages/db\` are leaves. \`packages/auth\` may use \`db\`, and \`packages/api\` may use \`auth\` and \`db\`. Server packages never import \`ui\`.
- Client code imports server packages with \`import type\` only. The exceptions are client-safe entries such as \`@<project>/api/schemas/*\` and \`@<project>/auth/client\`.
- Inside an app, components never import routes, and \`lib/\`, \`utils/\` and \`hooks/\` import neither.

Run it in CI. Edit the policies in the config to fit your architecture. Only TypeScript files are checked; \`.vue\`, \`.svelte\` and \`.astro\` files are not parsed.

`;
}

/** Setup notes for the Better Auth plugin addons (auth-*, recaptcha). */
function generateExampleFeatureSection(config: ProjectConfig, runCmd: string): string {
  if (!config.addons.includes("example-feature")) return "";
  const tests = config.addons.includes("vitest")
    ? "\n- `packages/api/src/routers/projects.test.ts`: permissions and isolation between organizations, on an in-memory Postgres"
    : "";
  return `## Example Feature

Projects are a complete feature to copy for your own. \`${runCmd} db:seed\` adds a demo organization with projects and two accounts, \`demo-owner@example.com\` and \`demo-member@example.com\` (password \`demo-password\`). Run it again to reset the demo data.

Its parts, in the order you would write them:

- \`packages/db/src/schema/projects.ts\` and \`packages/db/src/queries/projects.ts\`: the table, and queries that always filter by organization
- \`packages/auth/src/permissions.ts\`: who may create, update and delete projects
- \`packages/api/src/schemas/projects.ts\` and \`packages/api/src/routers/projects.ts\`: the input rules the forms share, and the procedures${tests}
- \`apps/web/src/app/projects\` and \`apps/web/src/components/projects\`: the list, create and edit screens
- \`apps/web/src/components/app-shell.tsx\`: the sidebar layout; add your screens to its navigation

\`${projectorCommand("generate resource --name invoice --fields title:string amount:decimal")}\` writes the same parts for your own data.

To remove it, delete these files and \`packages/db/scripts/seed.ts\`, then fix what \`${runCmd} check-types\` reports.
`;
}

function generateBetterAuthAddonsSection(config: ProjectConfig, bootstrap: boolean): string {
  const { addons, payments } = config;
  if (config.auth !== "better-auth") return "";
  const has = (addon: ProjectConfig["addons"][number]) => addons.includes(addon);
  const sendsEmail = AUTH_EMAIL_ADDONS.some((addon) => addons.includes(addon));
  const hasPluginAddon = BETTER_AUTH_PLUGIN_ADDONS.some((addon) => addons.includes(addon));
  if (!sendsEmail && !hasPluginAddon && !has("recaptcha")) {
    return "";
  }

  const lines = ["## Authentication", ""];
  lines.push(
    `Better Auth rate-limits auth endpoints everywhere but local development (\`NODE_ENV\` set to \`development\` or \`test\`; unset counts as production) and stores counters in the \`rateLimit\` table. ${bootstrap ? "`bootstrap` creates the auth tables with the rest of the schema." : "Apply the database schema after generating the project so the auth tables exist."}`,
    "",
  );
  if (sendsEmail) {
    lines.push(
      config.emailDeploy === "ses"
        ? "Auth emails (verification, password reset, magic links, codes, invitations) send through Amazon SES when `EMAIL_FROM` is set, otherwise through Resend when `RESEND_API_KEY` is set."
        : "Auth emails (verification, password reset, magic links, codes, invitations) send through Resend when `RESEND_API_KEY` is set; `EMAIL_FROM` sets the sender (Resend's test sender otherwise).",
      "In local development (`NODE_ENV` set to `development` or `test`) without a provider, emails are printed to the server console so you can open their links; anywhere else, including a deployment without `NODE_ENV`, sending throws instead of dropping them.",
      "",
    );
  }
  if (has("recaptcha")) {
    lines.push(
      "`RECAPTCHA_SECRET_KEY` and the public `RECAPTCHA_SITE_KEY` default to Google's reCAPTCHA v2 test keys, which always pass. Replace both with keys for your domain before deploying.",
      "",
    );
  }
  if (has("auth-social")) {
    lines.push(
      "Set `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` and `GITHUB_CLIENT_ID`/`GITHUB_CLIENT_SECRET` to enable each provider. Use `<server URL>/api/auth/callback/<provider>` as the OAuth redirect URL.",
      "",
    );
  }
  if (has("auth-admin")) {
    lines.push(
      "Accounts whose email is listed in `ADMIN_EMAILS` (comma-separated) get the admin role once that email is verified. Admins manage users at `/admin`.",
      "",
    );
  }
  if (has("auth-organization")) {
    lines.push(
      "Users create and switch organizations at `/organization`; invitations link to `/accept-invitation/<id>` and expire after 7 days.",
      "",
    );
    if (payments === "stripe") {
      lines.push(
        "Subscriptions belong to organizations. Create Stripe prices for the Pro and Team plans and set `STRIPE_PRO_PRICE_ID` and `STRIPE_TEAM_PRICE_ID`; only owners and admins can change the plan. Member limits per plan live in `packages/auth/src/plans.ts`, and display prices in `apps/web/src/lib/plans.ts`.",
        "",
      );
    }
  }
  if (payments === "stripe") {
    lines.push(
      "Billing stays off until `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` are set in the server's `.env`, so the app runs without a Stripe account; until then billing requests answer that billing is not set up.",
      "",
    );
  }
  if (has("auth-passkey")) {
    lines.push(
      "Passkeys are bound to the web app's hostname, so register them again after changing domains.",
      "",
    );
  }
  return `${lines.join("\n")}\n`;
}
