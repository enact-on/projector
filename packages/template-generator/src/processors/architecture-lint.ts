import type { ProjectConfig } from "@better-t-stack/types";

import type { VirtualFileSystem } from "../core/virtual-fs";

export const ARCHITECTURE_CONFIG_FILE = "eslint.architecture.config.js";

const NATIVE_FRONTENDS = new Set(["native-bare", "native-uniwind", "native-unistyles"]);

/** Apps whose code ships to a browser or device, so they may only type-import server packages. */
export function getClientApps(config: ProjectConfig): string[] {
  const apps: string[] = [];
  const hasWeb = config.frontend.some((value) => value !== "none" && !NATIVE_FRONTENDS.has(value));
  if (hasWeb && config.backend !== "self") apps.push("web");
  if (config.frontend.some((value) => NATIVE_FRONTENDS.has(value))) apps.push("native");
  return apps;
}

/**
 * The guarded procedures packages/api/src/index.ts exports for this config, or none when the
 * project has no RPC API or no auth (then every procedure is public by design).
 */
function getProcedureGuards(config: ProjectConfig): string[] {
  if (config.api !== "orpc" && config.api !== "trpc") return [];
  if (config.auth !== "better-auth" && config.auth !== "clerk") return [];
  const guards = ["protectedProcedure"];
  if (config.auth === "better-auth" && config.addons.includes("auth-organization")) {
    guards.push("orgProcedure", "orgPermissionProcedure");
  }
  if (config.auth === "better-auth" && config.addons.includes("auth-admin")) {
    guards.push("adminProcedure", "permissionProcedure");
  }
  return guards;
}

function listWords(values: string[]): string {
  if (values.length <= 1) return values.join("");
  return `${values.slice(0, -1).join(", ")} or ${values.at(-1)}`;
}

interface ProcedureGuardLint {
  /** Message constants for the top of the generated file. */
  constants: string;
  /** The flat-config entry. */
  entry: string;
  /** The header comment line. */
  summary: string;
}

/**
 * Keeps `publicProcedure` and the raw procedure builders out of the API package, except in
 * index.ts (where the guards are built) and routers/public.ts (the list of public procedures).
 * Undefined when the project has no guards to enforce.
 */
function procedureGuardLint(config: ProjectConfig): ProcedureGuardLint | undefined {
  const guards = getProcedureGuards(config);
  if (!guards.length) return undefined;
  const builder = config.api === "orpc" ? "o" : "t";
  const library =
    config.api === "orpc"
      ? { source: "@orpc/server", name: "os" }
      : { source: "@trpc/server", name: "initTRPC" };
  const publicMessage = `publicProcedure skips the sign-in check. Use ${listWords(guards)} from packages/api/src/index.ts. A procedure that must stay public (a health check, a webhook, a sign-up step) goes in packages/api/src/routers/public.ts, the list of public procedures.`;
  const builderMessage = `Build procedures from the guarded procedures in packages/api/src/index.ts (${listWords(guards)}): a raw procedure builder has no sign-in check.`;
  return {
    summary:
      "// - API procedures check the caller: publicProcedure is allowed only in\n//   packages/api/src/routers/public.ts, the list of procedures anyone may call.\n",
    constants: `const PUBLIC_PROCEDURE_MESSAGE =\n  ${JSON.stringify(publicMessage)};\nconst RAW_BUILDER_MESSAGE =\n  ${JSON.stringify(builderMessage)};\n`,
    entry: `
  // Access control: API procedures check the caller. publicProcedure and the raw builders are
  // allowed only where the guards are built (index.ts) and in routers/public.ts.
  {
    files: ["packages/api/src/**/*.{ts,tsx,mts,cts}"],
    ignores: ["packages/api/src/index.ts", "packages/api/src/routers/public.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "ImportSpecifier[imported.name='publicProcedure']",
          message: PUBLIC_PROCEDURE_MESSAGE,
        },
        {
          selector: "MemberExpression[property.name='publicProcedure']",
          message: PUBLIC_PROCEDURE_MESSAGE,
        },
        {
          selector: "ImportDeclaration[source.value=/^[.]/] > ImportSpecifier[imported.name='${builder}']",
          message: RAW_BUILDER_MESSAGE,
        },
        {
          selector:
            "ImportDeclaration[source.value='${library.source}'] > ImportSpecifier[imported.name='${library.name}']",
          message: RAW_BUILDER_MESSAGE,
        },
      ],
    },
  },`,
  };
}

function micromatchSet(values: string[]): string {
  return values.length === 1 ? values[0]! : `{${values.join(",")}}`;
}

/**
 * Writes the JS Boundaries architecture config. It is emitted from code rather than a
 * Handlebars template because its messages and selectors use `{{ ... }}` placeholders that
 * eslint-plugin-boundaries resolves at lint time.
 */
export function writeArchitectureLintConfig(vfs: VirtualFileSystem, config: ProjectConfig): void {
  const clientApps = getClientApps(config);
  const fullstackWeb = config.backend === "self";
  const guardLint = procedureGuardLint(config);

  const clientPolicies = clientApps.length
    ? `
            // Client apps ship to browsers and devices: server packages are type-only there.
            {
              from: { element: { types: APP_TYPES, captured: { app: CLIENT_APPS } } },
              disallow: { dependency: { source: workspace("{api,auth,db,email}"), kind: "value" } },
              message: CLIENT_MESSAGE,
            },
            {
              from: { element: { types: APP_TYPES, captured: { app: CLIENT_APPS } } },
              allow: { dependency: { source: CLIENT_SAFE_ENTRIES } },
            },`
    : "";

  const fullstackPolicies = fullstackWeb
    ? `
            // In the fullstack web app, components also render in the browser. Server packages
            // belong in route handlers, server functions and src/services.ts.
            {
              from: { element: { type: "app-components", captured: { app: "web" } } },
              disallow: { dependency: { source: workspace("{api,auth,db,email}"), kind: "value" } },
              message: CLIENT_MESSAGE,
            },
            {
              from: { element: { type: "app-components", captured: { app: "web" } } },
              allow: { dependency: { source: CLIENT_SAFE_ENTRIES } },
            },`
    : "";

  const content = `// Architecture rules for this monorepo, enforced by JS Boundaries (eslint-plugin-boundaries).
// Run them with \`lint:architecture\`. Docs: https://www.jsboundaries.dev
//
// - Apps are deployed separately and never import each other; shared code lives in packages/.
// - Packages never import apps.
// - Package layers: ui and db are leaves, auth may use db, api may use auth and db, and
//   nothing on the server imports ui.
// - Client code imports server packages with \`import type\` only. Runtime imports are
//   limited to client-safe entries (api/schemas, auth/client).
// - Inside an app: routes may use components and lib; components may use lib; lib, utils
//   and hooks import neither.
${guardLint?.summary ?? ""}//
// Placeholders such as {{ from.element.captured.app }} are filled in by the plugin.
import boundaries from "eslint-plugin-boundaries";
import tsParser from "@typescript-eslint/parser";

const SCOPE = "@${config.projectName}";
${clientApps.length ? `const CLIENT_APPS = "${micromatchSet(clientApps)}";\n` : ""}const CLIENT_SAFE_ENTRIES = [\`\${SCOPE}/api/schemas/**\`, \`\${SCOPE}/auth/client\`];
const APP_TYPES = ["app", "app-routes", "app-components", "app-shared"];
const CLIENT_MESSAGE =
  "{{ from.element.captured.app }} code runs on the client: import {{ dependency.source }} with \`import type\`, or use a client-safe entry (api/schemas, auth/client).";
${guardLint?.constants ?? ""}
/** Matches imports of the named workspace packages and their subpaths. */
const workspace = (names) => \`\${SCOPE}/\${names}{,/**}\`;

export default [
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/build/**",
      "**/.next/**",
      "**/.nuxt/**",
      "**/.output/**",
      "**/.nitro/**",
      "**/.svelte-kit/**",
      "**/.astro/**",
      "**/.expo/**",
      "**/.turbo/**",
      "**/.wrangler/**",
      "**/.alchemy/**",
      "**/.tanstack/**",
      "**/.react-router/**",
      "**/*.gen.ts",
      "**/convex/_generated/**",
      // Compiled message catalogs (Paraglide, wuchale): build output, regenerated by i18n:compile.
      "**/paraglide/**",
      "apps/*/src/locales/**",
      // Tests and their output: fixtures may reach across layers to set up state.
      "**/coverage/**",
      "**/e2e/**",
      "**/test/**",
      "**/tests/**",
      "**/__tests__/**",
      "**/*.{test,spec}.{ts,tsx,mts,cts}",
    ],
  },
  {
    files: ["apps/*/**/*.{ts,tsx,mts,cts}", "packages/*/src/**/*.{ts,tsx,mts,cts}"],
    languageOptions: { parser: tsParser },
    plugins: { boundaries },
    settings: {
      "import/resolver": {
        typescript: {
          alwaysTryTypes: true,
          project: ["apps/*/tsconfig.json", "packages/*/tsconfig.json"],
          noWarnOnMultipleProjects: true,
        },
      },
      "boundaries/root-path": import.meta.dirname,
      "boundaries/legacy-templates": false,
      "boundaries/include": ["apps/*/**", "packages/*/src/**"],
      // First match wins, so the narrower folders come before \`apps/*\`.
      "boundaries/elements": [
        {
          type: "app-components",
          pattern: [
            "apps/*/src/lib/components",
            "apps/*/src/components",
            "apps/*/app/components",
            "apps/*/components",
          ],
          capture: ["app"],
        },
        {
          type: "app-routes",
          pattern: [
            "apps/*/src/routes",
            "apps/*/src/app",
            "apps/*/src/pages",
            "apps/*/app/pages",
            "apps/*/app",
          ],
          capture: ["app"],
        },
        {
          type: "app-shared",
          pattern: [
            "apps/*/src/lib",
            "apps/*/src/utils",
            "apps/*/src/hooks",
            "apps/*/app/composables",
            "apps/*/app/utils",
            "apps/*/lib",
            "apps/*/utils",
            "apps/*/hooks",
          ],
          capture: ["app"],
        },
        { type: "app", pattern: "apps/*", capture: ["app"] },
        { type: "package", pattern: "packages/*", capture: ["pkg"] },
      ],
    },
    rules: {
      "boundaries/dependencies": [
        "error",
        {
          default: "allow",
          // Workspace imports that a package.json does not declare never resolve, so the
          // package rules match the import source and must also see unresolved imports.
          checkAllOrigins: true,
          policies: [
            {
              from: { element: { types: APP_TYPES } },
              disallow: {
                to: {
                  element: {
                    types: APP_TYPES,
                    captured: { app: "!{{ from.element.captured.app }}" },
                  },
                },
              },
              message:
                "Apps are deployed separately: apps/{{ from.element.captured.app }} cannot import apps/{{ to.element.captured.app }}. Move shared code to a package.",
            },
            {
              from: { element: { type: "package" } },
              disallow: { to: { element: { types: APP_TYPES } } },
              message:
                "Packages cannot import apps. Pass what packages/{{ from.element.captured.pkg }} needs in as an argument.",
            },
            {
              from: { element: { type: "package", captured: { pkg: "ui" } } },
              disallow: { dependency: { source: workspace("!(ui)") } },
              message:
                "packages/ui holds presentational components only; it cannot import {{ dependency.source }}.",
            },
            {
              from: { element: { type: "package", captured: { pkg: "db" } } },
              disallow: { dependency: { source: workspace("!(db)") } },
              message: "packages/db is the bottom layer; it cannot import {{ dependency.source }}.",
            },
            {
              from: { element: { type: "package", captured: { pkg: "auth" } } },
              disallow: { dependency: { source: workspace("{api,ui}") } },
              message: "packages/auth sits below the API; it cannot import {{ dependency.source }}.",
            },
            {
              from: { element: { type: "package", captured: { pkg: "api" } } },
              disallow: { dependency: { source: workspace("ui") } },
              message: "packages/api runs on the server; it cannot import UI components.",
            },
            {
              from: { element: { type: "package", captured: { pkg: "email" } } },
              disallow: { dependency: { source: workspace("{api,auth}") } },
              message:
                "packages/email cannot import {{ dependency.source }}; pass the data it renders in instead.",
            },${clientPolicies}${fullstackPolicies}
            {
              from: { element: { type: "app-components" } },
              disallow: {
                to: {
                  element: {
                    type: "app-routes",
                    captured: { app: "{{ from.element.captured.app }}" },
                  },
                },
              },
              message:
                "Components cannot import route modules; move the shared piece into components/ or lib/.",
            },
            {
              from: { element: { type: "app-shared" } },
              disallow: {
                to: {
                  element: {
                    types: ["app-routes", "app-components"],
                    captured: { app: "{{ from.element.captured.app }}" },
                  },
                },
              },
              message:
                "lib/, utils/ and hooks/ sit below components and routes; they cannot import {{ to.element.types.[0] }} modules.",
            },
          ],
        },
      ],
    },
  },${guardLint?.entry ?? ""}
];
`;

  vfs.writeFile(ARCHITECTURE_CONFIG_FILE, content);
}
