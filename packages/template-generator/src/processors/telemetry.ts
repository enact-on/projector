import {
  getSentryServerSetup,
  getSvelteKitSentryServerSetup,
  type SvelteKitSentryServerSetup,
  type ProjectConfig,
} from "@better-t-stack/types";

import type { VirtualFileSystem } from "../core/virtual-fs";
import { type AvailableDependencies, addPackageDependency } from "../utils/add-deps";

/**
 * Sentry and PostHog addons: dependencies and edits to files that other parts of
 * the generator own. New files come from `template-handlers/addons.ts`.
 */

const WEB_PACKAGE = "apps/web/package.json";
const SERVER_PACKAGE = "apps/server/package.json";

function sentryWebSdk(
  frontend: ProjectConfig["frontend"][number],
): AvailableDependencies | undefined {
  switch (frontend) {
    case "next":
      return "@sentry/nextjs";
    case "tanstack-start":
      return "@sentry/tanstackstart-react";
    case "tanstack-router":
      return "@sentry/react";
    case "react-router":
      return "@sentry/react-router";
    case "nuxt":
      return "@sentry/nuxt";
    case "svelte":
      return "@sentry/sveltekit";
    case "solid":
      return "@sentry/solid";
    case "astro":
      return "@sentry/astro";
    default:
      return undefined;
  }
}

const SENTRY_CLOUDFLARE_IMPORTERS = ["tanstack-start", "nuxt"];
const POSTHOG_REACT_FRONTENDS = ["next", "tanstack-start", "tanstack-router", "react-router"];
const POSTHOG_JS_FRONTENDS = ["svelte", "solid", "astro"];

export function processTelemetryDeps(vfs: VirtualFileSystem, config: ProjectConfig): void {
  const hasSentry = config.addons.includes("sentry");
  const hasPosthog = config.addons.includes("posthog");
  if (!hasSentry && !hasPosthog) return;

  if (vfs.exists(WEB_PACKAGE)) {
    const dependencies = new Set<AvailableDependencies>();
    for (const frontend of config.frontend) {
      const sentrySdk = sentryWebSdk(frontend);
      if (hasSentry && sentrySdk) dependencies.add(sentrySdk);
      // These Cloudflare entries import @sentry/cloudflare directly.
      if (
        hasSentry &&
        config.webDeploy === "cloudflare" &&
        SENTRY_CLOUDFLARE_IMPORTERS.includes(frontend)
      ) {
        dependencies.add("@sentry/cloudflare");
      }
      if (!hasPosthog) continue;
      if (POSTHOG_REACT_FRONTENDS.includes(frontend)) {
        dependencies.add("posthog-js");
        dependencies.add("@posthog/react");
      } else if (POSTHOG_JS_FRONTENDS.includes(frontend)) {
        dependencies.add("posthog-js");
      } else if (frontend === "nuxt") {
        dependencies.add("@posthog/nuxt");
      }
    }
    if (dependencies.size > 0) {
      addPackageDependency({ vfs, packagePath: WEB_PACKAGE, dependencies: [...dependencies] });
    }
  }

  const serverDependencies = getSentryServerDependencies(config);
  if (serverDependencies.length > 0 && vfs.exists(SERVER_PACKAGE)) {
    addPackageDependency({ vfs, packagePath: SERVER_PACKAGE, dependencies: serverDependencies });
  }
}

function getSentryServerDependencies(config: ProjectConfig): AvailableDependencies[] {
  const setup = getSentryServerSetup(config);
  if (setup === "none") return [];
  // @sentry/hono picks its runtime SDK up as a peer dependency.
  if (setup === "cloudflare") return ["@sentry/hono", "@sentry/cloudflare"];
  const runtimeSdk = config.runtime === "bun" ? "@sentry/bun" : "@sentry/node";
  switch (config.backend) {
    case "elysia":
      return ["@sentry/elysia"];
    case "hono":
      // @sentry/hono picks its runtime SDK up as a peer dependency.
      return ["@sentry/hono", runtimeSdk];
    default:
      return [runtimeSdk];
  }
}

export function processTelemetryWiring(vfs: VirtualFileSystem, config: ProjectConfig): void {
  if (config.addons.includes("sentry") && config.frontend.includes("svelte")) {
    const path = "apps/web/src/hooks.server.ts";
    const setup = getSvelteKitSentryServerSetup(config);
    vfs.writeFile(path, addSentryToSvelteKitHooks(vfs.readFile(path), { setup }));
  }
  if (
    config.addons.includes("sentry") &&
    config.frontend.includes("tanstack-start") &&
    config.webDeploy === "cloudflare"
  ) {
    wireTanstackStartSentryMiddleware(vfs, "apps/web/src/start.ts");
  }
  if (config.addons.includes("posthog") && config.frontend.includes("tanstack-start")) {
    wireTanstackStartPostHog(vfs, "apps/web/src/routes/__root.tsx");
  }
}

const SVELTEKIT_SENTRY_IMPORT = 'import * as Sentry from "@sentry/sveltekit";';
const SVELTEKIT_SEQUENCE_IMPORT = 'import { sequence } from "@sveltejs/kit/hooks";';
const SENTRY_HOOKS_MARKER = "// Sentry runs first so it traces the whole request.";
const SVELTEKIT_DSN_IMPORT = 'import { PUBLIC_SENTRY_DSN } from "$app/env/public";';
const SENTRY_INIT_MARKER =
  "// This adapter cannot load instrumentation.server.ts, so the server SDK starts here.";
const SENTRY_INIT = [
  SENTRY_INIT_MARKER,
  "// Sentry stays disabled until PUBLIC_SENTRY_DSN is set.",
  "Sentry.init({",
  "  dsn: PUBLIC_SENTRY_DSN,",
  "  // Capture every trace in development; sample in production.",
  "  tracesSampleRate: import.meta.env.PROD ? 0.1 : 1.0,",
  "});",
  "",
];
const SENTRY_CLOUDFLARE_INIT = [
  "  // Starts the SDK in the Cloudflare Worker. Sentry stays disabled until PUBLIC_SENTRY_DSN is set.",
  "  Sentry.initCloudflareSentryHandle({",
  "    dsn: PUBLIC_SENTRY_DSN,",
  "    // Capture every trace in development; sample in production.",
  "    tracesSampleRate: import.meta.env.PROD ? 0.1 : 1.0,",
  "  }),",
];
const SENTRY_HANDLE_ERROR_ALIAS =
  "const sentryHandleError = Sentry.handleErrorWithSentry(handleError);";

/**
 * Adds Sentry's request handler and error hook to a SvelteKit `hooks.server.ts`.
 * A `handle` that auth, i18n or evlog already exports keeps running after Sentry
 * through `sequence`, and an existing `handleError` is passed to Sentry's.
 * The server SDK also starts here unless the adapter loads `instrumentation.server.ts`
 * (`setup`). {@link removeSentryFromSvelteKitHooks} reverses it.
 */
export function addSentryToSvelteKitHooks(
  content: string | undefined,
  { setup = "instrumentation" }: { setup?: SvelteKitSentryServerSetup } = {},
): string {
  const existing = content?.trim() ? content : "";
  if (existing.includes(SENTRY_HOOKS_MARKER)) return existing;

  let updated = existing;
  let hasHandle = false;
  let hasHandleError = false;

  // evlog's own hooks file: `export const { handle, handleError } = createEvlogHooks(...)`.
  updated = updated.replace(/export const \{\s*handle,\s*handleError\s*\}\s*=/, () => {
    hasHandle = true;
    hasHandleError = true;
    return "const { handle: appHandle, handleError: appHandleError } =";
  });
  updated = updated.replace(/export const handle(\s*:\s*Handle)?\s*=/, (_match, type?: string) => {
    hasHandle = true;
    return `const appHandle${type ?? ""} =`;
  });
  updated = updated.replace(
    /export const handleError(\s*:\s*HandleServerError)?\s*=/,
    (_match, type?: string) => {
      hasHandleError = true;
      return `const appHandleError${type ?? ""} =`;
    },
  );
  // A re-export of a local `handleError` keeps its name, so Sentry's is exported under an alias.
  let reexportsHandleError = false;
  updated = updated.replace(/\nexport \{ handleError \};\n?/, () => {
    reexportsHandleError = true;
    return "\n";
  });

  const handle =
    setup === "cloudflare"
      ? [
          "export const handle = sequence(",
          ...SENTRY_CLOUDFLARE_INIT,
          "  Sentry.sentryHandle(),",
          ...(hasHandle ? ["  appHandle,"] : []),
          ");",
        ].join("\n")
      : hasHandle
        ? "export const handle = sequence(Sentry.sentryHandle(), appHandle);"
        : "export const handle = Sentry.sentryHandle();";
  const handleError = reexportsHandleError
    ? `${SENTRY_HANDLE_ERROR_ALIAS}\nexport { sentryHandleError as handleError };`
    : `export const handleError = Sentry.handleErrorWithSentry(${hasHandleError ? "appHandleError" : ""});`;

  const imports =
    setup === "instrumentation"
      ? [SVELTEKIT_SENTRY_IMPORT]
      : [SVELTEKIT_DSN_IMPORT, SVELTEKIT_SENTRY_IMPORT];
  if ((hasHandle || setup === "cloudflare") && !updated.includes(SVELTEKIT_SEQUENCE_IMPORT)) {
    imports.push(SVELTEKIT_SEQUENCE_IMPORT);
  }

  return [
    ...imports,
    ...(updated.trim() ? [updated.trimEnd(), ""] : [""]),
    ...(setup === "hooks" ? SENTRY_INIT : []),
    SENTRY_HOOKS_MARKER,
    handle,
    "",
    "// Reports server errors to Sentry.",
    handleError,
    "",
  ].join("\n");
}

/** Reverses {@link addSentryToSvelteKitHooks}, so another tool can patch the original hooks. */
export function removeSentryFromSvelteKitHooks(content: string): string {
  const markerIndex = content.indexOf(SENTRY_HOOKS_MARKER);
  if (markerIndex === -1) return content;
  const initIndex = content.indexOf(SENTRY_INIT_MARKER);

  let original = content.slice(0, initIndex === -1 ? markerIndex : initIndex);
  original = original.replace(/^import \* as Sentry from "@sentry\/sveltekit";\n?/m, "");
  original = original.replace(`${SVELTEKIT_DSN_IMPORT}\n`, "");
  if (!/\bsequence\(/.test(original)) {
    original = original.replace(/^import \{ sequence \} from "@sveltejs\/kit\/hooks";\n?/m, "");
  }
  if (content.includes(SENTRY_HANDLE_ERROR_ALIAS)) {
    original = `${original.trimEnd()}\nexport { handleError };`;
  }
  original = original
    .replace(
      "const { handle: appHandle, handleError: appHandleError } =",
      "export const { handle, handleError } =",
    )
    .replace(
      /const appHandle(\s*:\s*Handle)?\s*=/,
      (_match, type?: string) => `export const handle${type ?? ""} =`,
    )
    .replace(
      /const appHandleError(\s*:\s*HandleServerError)?\s*=/,
      (_match, type?: string) => `export const handleError${type ?? ""} =`,
    );

  return original.trim() ? `${original.trimEnd()}\n` : "";
}

const SENTRY_START_IMPORT =
  'import { sentryGlobalFunctionMiddleware, sentryGlobalRequestMiddleware } from "@sentry/tanstackstart-react";';

const SENTRY_START_FILE = `${SENTRY_START_IMPORT}
import { createCsrfMiddleware, createStart } from "@tanstack/react-start";

// A custom start.ts turns off TanStack Start's default CSRF check on server functions.
const csrfMiddleware = createCsrfMiddleware({
  filter: (ctx) => ctx.handlerType === "serverFn",
});

// Sentry's middleware runs first, so it reports errors from every request and server function.
export const startInstance = createStart(() => ({
  requestMiddleware: [sentryGlobalRequestMiddleware, csrfMiddleware],
  functionMiddleware: [sentryGlobalFunctionMiddleware],
}));
`;

/**
 * TanStack Start handles errors from server routes and server functions itself,
 * so the Worker's `withSentry` never sees them. Sentry's global middlewares report
 * them. Clerk and i18n may already own `src/start.ts`; their middleware arrays
 * get Sentry's prepended.
 */
function wireTanstackStartSentryMiddleware(vfs: VirtualFileSystem, path: string): void {
  const content = vfs.readFile(path);
  if (content === undefined) {
    vfs.writeFile(path, SENTRY_START_FILE);
    return;
  }
  if (content.includes("sentryGlobalRequestMiddleware")) return;
  if (!content.includes("requestMiddleware: [") || content.includes("functionMiddleware")) return;

  const updated = content.replace(
    "requestMiddleware: [",
    "functionMiddleware: [sentryGlobalFunctionMiddleware],\nrequestMiddleware: [sentryGlobalRequestMiddleware, ",
  );
  vfs.writeFile(path, `${SENTRY_START_IMPORT}\n${updated}`);
}

/**
 * Wraps the routed content of the TanStack Start root document in PostHog's
 * provider. The root renders a different document per auth/backend setup, and
 * each of them renders `<Outlet />` exactly where the provider belongs.
 */
function wireTanstackStartPostHog(vfs: VirtualFileSystem, path: string): void {
  const content = vfs.readFile(path);
  if (content === undefined || !content.includes("<Outlet />")) return;
  if (content.includes("PostHogProvider")) return;

  const updated = content
    .split("<Outlet />")
    .join("<PostHogProvider client={posthog}><Outlet /></PostHogProvider>");

  vfs.writeFile(
    path,
    [
      'import { PostHogProvider } from "@posthog/react";',
      'import { posthog } from "../lib/posthog";',
      updated,
    ].join("\n"),
  );
}
