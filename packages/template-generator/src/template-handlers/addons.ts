import {
  getAiAgentHost,
  getSentryServerSetup,
  supportsSvelteKitServerInstrumentation,
  type ProjectConfig,
} from "@better-t-stack/types";

import type { VirtualFileSystem } from "../core/virtual-fs";
import { type TemplateData, processTemplatesFromPrefix } from "./utils";

export async function processAddonTemplates(
  vfs: VirtualFileSystem,
  templates: TemplateData,
  config: ProjectConfig,
): Promise<void> {
  if (!config.addons || config.addons.length === 0) return;

  for (const addon of config.addons) {
    if (addon === "none") continue;

    // Task runners are handled programmatically by generators.
    if (addon === "turborepo" || addon === "nx" || addon === "vite-plus") continue;

    if (addon === "pwa") {
      if (
        config.frontend.some((frontend) => ["solid", "react-router", "next"].includes(frontend))
      ) {
        processTemplatesFromPrefix(vfs, templates, "addons/pwa/apps/web/ssr", "apps/web", config);
      }
      if (config.frontend.includes("next")) {
        processTemplatesFromPrefix(vfs, templates, "addons/pwa/apps/web/next", "apps/web", config);
      } else if (
        config.frontend.some((f) => ["tanstack-router", "react-router", "solid"].includes(f))
      ) {
        processTemplatesFromPrefix(vfs, templates, "addons/pwa/apps/web/vite", "apps/web", config);
        if (config.frontend.some((f) => ["react-router", "solid"].includes(f))) {
          processTemplatesFromPrefix(
            vfs,
            templates,
            "addons/pwa/apps/web/vite-ssr",
            "apps/web",
            config,
          );
        }
      }
      continue;
    }

    if (addon === "turnstile") {
      const isReactWeb = config.frontend.some((frontend) =>
        ["next", "tanstack-router", "tanstack-start", "react-router"].includes(frontend),
      );
      if (isReactWeb) {
        processTemplatesFromPrefix(vfs, templates, "addons/turnstile/react", "", config);
      }
      if (config.frontend.includes("svelte")) {
        processTemplatesFromPrefix(vfs, templates, "addons/turnstile/svelte", "", config);
      }
      if (config.frontend.includes("solid")) {
        processTemplatesFromPrefix(vfs, templates, "addons/turnstile/solid", "", config);
      }
      if (config.frontend.includes("astro")) {
        processTemplatesFromPrefix(vfs, templates, "addons/turnstile/astro", "", config);
      }
      if (config.frontend.includes("nuxt")) {
        processTemplatesFromPrefix(vfs, templates, "addons/turnstile/nuxt", "", config);
      }
      continue;
    }

    // Sentry and PostHog write framework files below; the server and shared files are
    // emitted once after this loop so selecting both addons does not overwrite them.
    if (addon === "sentry" || addon === "posthog") continue;

    // The AI addons share the chat endpoint and are emitted together below.
    if (addon === "mastra" || addon === "assistant-ui" || addon === "copilotkit") continue;

    processTemplatesFromPrefix(vfs, templates, `addons/${addon}`, "", config);
  }

  processTelemetryAddonTemplates(vfs, templates, config);
  processAiAddonTemplates(vfs, templates, config);
}

/**
 * Emits the Mastra, assistant-ui and CopilotKit files. The agent and endpoint handlers
 * live in the Hono server (`apps/server`) or, with backend `self`, in the web app, which
 * mounts them as server routes. `/chat` is served when Mastra or assistant-ui is selected
 * and streams from Mastra when it is present, otherwise from the AI SDK directly.
 */
function processAiAddonTemplates(
  vfs: VirtualFileSystem,
  templates: TemplateData,
  config: ProjectConfig,
): void {
  const host = getAiAgentHost(config);
  if (host === "none") return;

  const hasMastra = config.addons.includes("mastra");
  const hasAssistantUi = config.addons.includes("assistant-ui");
  const hasCopilotKit = config.addons.includes("copilotkit");
  const web = "apps/web";
  const hostDir = host === "server" ? "apps/server" : web;
  const emit = (prefix: string, dest: string) =>
    processTemplatesFromPrefix(vfs, templates, prefix, dest, config);

  const fullstackFramework =
    host === "web"
      ? config.frontend.find((frontend) => frontend === "next" || frontend === "tanstack-start")
      : undefined;

  if (hasMastra) emit("addons/mastra", hostDir);

  if (hasMastra || hasAssistantUi) {
    emit("addons/ai-chat/base", hostDir);
    if (fullstackFramework) emit(`addons/ai-chat/routes/${fullstackFramework}`, web);
  }

  if (hasCopilotKit) {
    emit("addons/copilotkit/server", hostDir);
    if (fullstackFramework) emit(`addons/copilotkit/routes/${fullstackFramework}`, web);
  }

  const reactFramework = config.frontend.find((frontend) =>
    ["next", "tanstack-router", "tanstack-start", "react-router"].includes(frontend),
  );
  if (!reactFramework) return;
  const pageDir =
    reactFramework === "next" || reactFramework === "react-router" ? reactFramework : "tanstack";

  if (hasAssistantUi) {
    emit("addons/assistant-ui/web", web);
    emit(`addons/assistant-ui/${pageDir}`, web);
  }
  if (hasCopilotKit) {
    emit("addons/copilotkit/web", web);
    emit(`addons/copilotkit/${pageDir}`, web);
  }
}

/**
 * Emits the Sentry and PostHog files. A file both addons need (a client entry
 * point) lives under `addons/telemetry` and renders the selected SDKs together.
 */
function processTelemetryAddonTemplates(
  vfs: VirtualFileSystem,
  templates: TemplateData,
  config: ProjectConfig,
): void {
  const hasSentry = config.addons.includes("sentry");
  const hasPosthog = config.addons.includes("posthog");
  if (!hasSentry && !hasPosthog) return;

  const web = "apps/web";
  const frontend = config.frontend;
  const emit = (prefix: string, dest: string) =>
    processTemplatesFromPrefix(vfs, templates, prefix, dest, config);

  if (frontend.includes("next")) {
    emit("addons/telemetry/next", web);
    if (hasSentry) emit("addons/sentry/next", web);
  }
  if (frontend.includes("tanstack-start")) {
    if (hasSentry) emit("addons/sentry/tanstack-start", web);
    if (hasPosthog) emit("addons/posthog/vite-react", web);
  }
  if (frontend.includes("tanstack-router") && hasPosthog) {
    emit("addons/posthog/vite-react", web);
  }
  if (frontend.includes("react-router")) {
    emit("addons/telemetry/react-router", web);
    if (hasPosthog) emit("addons/posthog/vite-react", web);
  }
  if (frontend.includes("nuxt") && hasSentry) {
    emit("addons/sentry/nuxt", web);
  }
  if (frontend.includes("svelte")) {
    emit("addons/telemetry/svelte", web);
    // Adapters that cannot load instrumentation.server.ts initialize Sentry in hooks.server.ts.
    if (hasSentry && supportsSvelteKitServerInstrumentation(config)) {
      emit("addons/sentry/svelte", web);
    }
  }
  if (frontend.includes("solid")) {
    emit("addons/telemetry/solid", web);
  }
  if (frontend.includes("astro")) {
    if (hasSentry) emit("addons/sentry/astro", web);
    if (hasPosthog) emit("addons/posthog/astro", web);
  }

  const serverSetup = getSentryServerSetup(config);
  if (serverSetup === "preload" || (serverSetup === "inline" && config.backend === "elysia")) {
    emit("addons/sentry/server", "apps/server");
  }
}
