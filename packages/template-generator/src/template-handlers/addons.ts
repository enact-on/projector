import {
  getAiAgentHost,
  getSentryServerSetup,
  getSvelteKitSentryServerSetup,
  isProviderAddon,
  isProviderAddonAvailable,
  PROVIDER_ADDON_PROVIDER,
  type ProjectConfig,
  type ProviderAddon,
} from "@better-t-stack/types";

import type { VirtualFileSystem } from "../core/virtual-fs";
import { writeArchitectureLintConfig } from "../processors/architecture-lint";
import { writeBundleAnalysis } from "../processors/bundle-analysis";
import { DESIGN_MD_PATH, installDesignCheck } from "../processors/design-md-generator";
import { processExampleFeatureTemplates } from "../processors/example-feature";
import { addAntiSlopToKnipConfig, writeKnipConfig } from "../processors/knip-config";
import { supportsShadcnLint } from "../processors/shadcn-lint-config";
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

    if (addon === "boundaries") {
      writeArchitectureLintConfig(vfs, config);
      continue;
    }

    if (addon === "knip") {
      writeKnipConfig(vfs, config);
      continue;
    }

    if (addon === "bundle-analyzer") {
      writeBundleAnalysis(vfs, config);
      continue;
    }

    if (addon === "stylelint") {
      processTemplatesFromPrefix(vfs, templates, "addons/stylelint", "", config);
      // On `add`, a project with DESIGN.md gets its token check too; on create,
      // DESIGN.md is written after the addons and installs the check itself.
      if (vfs.exists(DESIGN_MD_PATH) && supportsShadcnLint(config)) {
        installDesignCheck(vfs, templates, config);
      }
      continue;
    }

    if (addon === "anti-slop") {
      processTemplatesFromPrefix(vfs, templates, "addons/anti-slop", "", config);
      // Knip reads the vendored plugin through `lint:slop`; on `add`, knip.json already exists.
      addAntiSlopToKnipConfig(vfs);
      continue;
    }

    if (addon === "example-feature") {
      processExampleFeatureTemplates(vfs, templates, config);
      continue;
    }

    if (addon === "commitlint") {
      processTemplatesFromPrefix(vfs, templates, "addons/commitlint/base", "", config);
      if (config.addons.includes("husky")) {
        processTemplatesFromPrefix(vfs, templates, "addons/commitlint/husky", "", config);
      }
      continue;
    }

    if (addon === "strict-hooks") {
      processTemplatesFromPrefix(vfs, templates, "addons/strict-hooks/base", "", config);
      if (config.addons.includes("husky")) {
        processTemplatesFromPrefix(vfs, templates, "addons/strict-hooks/husky", "", config);
      }
      continue;
    }

    // Varlock validates env itself; env-check then only adds `varlock load` scripts.
    if (addon === "env-check" && config.addons.includes("varlock")) continue;

    // Sentry and PostHog write framework files below; the server and shared files are
    // emitted once after this loop so selecting both addons does not overwrite them.
    if (addon === "sentry" || addon === "posthog") continue;

    if (addon === "onesignal") {
      processOneSignalAddonTemplates(vfs, templates, config);
      continue;
    }
    // The AI addons share the chat endpoint and are emitted together below.
    if (addon === "mastra" || addon === "assistant-ui" || addon === "copilotkit") continue;

    if (isProviderAddon(addon)) {
      processProviderAddonTemplates(vfs, templates, config, addon);
      continue;
    }

    processTemplatesFromPrefix(vfs, templates, `addons/${addon}`, "", config);
  }

  processTelemetryAddonTemplates(vfs, templates, config);
  processAiAddonTemplates(vfs, templates, config);
}

/**
 * Provider addon modules (aws-*, cloudflare-*, neon-*) read bindings that only the
 * Alchemy renderer provisions, and their SDKs come from the renderer's app deps. Emit
 * them only when the addon is available for this deploy target, so an unavailable
 * addon never leaves modules that fail to typecheck. The templates target the server
 * Worker; with a self (fullstack) backend on Cloudflare the web Worker hosts them.
 */
function processProviderAddonTemplates(
  vfs: VirtualFileSystem,
  templates: TemplateData,
  config: ProjectConfig,
  addon: ProviderAddon,
): void {
  if (!isProviderAddonAvailable(addon, config)) return;

  const hostedByWebWorker =
    PROVIDER_ADDON_PROVIDER[addon] === "cloudflare" &&
    config.backend === "self" &&
    config.webDeploy === "cloudflare" &&
    config.serverDeploy !== "cloudflare";

  if (hostedByWebWorker) {
    processTemplatesFromPrefix(vfs, templates, `addons/${addon}/apps/server`, "apps/web", config);
    return;
  }

  processTemplatesFromPrefix(vfs, templates, `addons/${addon}`, "", config);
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

  // With Better Auth, TanStack mounts the chat page under the `_auth` layout, which redirects
  // signed-out visitors: the chat endpoints only answer signed-in users.
  const chatPageDir =
    pageDir === "tanstack" && config.auth === "better-auth" ? "tanstack-auth" : pageDir;
  if (hasAssistantUi) {
    emit("addons/assistant-ui/web", web);
    emit(`addons/assistant-ui/${chatPageDir}`, web);
  }
  if (hasCopilotKit) {
    emit("addons/copilotkit/web", web);
    emit(`addons/copilotkit/${chatPageDir}`, web);
  }
}

const ONESIGNAL_REACT_FRONTENDS = ["next", "tanstack-start", "tanstack-router", "react-router"];
const ONESIGNAL_NATIVE_FRONTENDS = ["native-bare", "native-uniwind", "native-unistyles"];

/**
 * Emits the OneSignal files: the root service worker and a sync module for each
 * web framework, and a sync component for the Expo app. Mounting them in
 * providers and layouts happens in `processors/onesignal.ts`.
 */
function processOneSignalAddonTemplates(
  vfs: VirtualFileSystem,
  templates: TemplateData,
  config: ProjectConfig,
): void {
  const web = "apps/web";
  const frontend = config.frontend;
  const emit = (prefix: string, dest: string) =>
    processTemplatesFromPrefix(vfs, templates, prefix, dest, config);

  const hasWeb = frontend.some((value) =>
    [...ONESIGNAL_REACT_FRONTENDS, "nuxt", "svelte", "solid", "astro"].includes(value),
  );
  if (hasWeb) {
    // The worker must be served from the site root; SvelteKit serves static/, the rest public/.
    emit(
      "addons/onesignal/worker",
      frontend.includes("svelte") ? `${web}/static` : `${web}/public`,
    );
  }

  if (frontend.some((value) => ONESIGNAL_REACT_FRONTENDS.includes(value))) {
    emit("addons/onesignal/react", web);
  }
  if (frontend.includes("nuxt")) {
    emit("addons/onesignal/web-sdk", `${web}/app/lib`);
    emit("addons/onesignal/nuxt", web);
  }
  if (frontend.includes("svelte")) {
    emit("addons/onesignal/web-sdk", `${web}/src/lib`);
    emit("addons/onesignal/svelte", web);
    // hooks.client.ts imports the sync module; it also renders any Sentry or PostHog setup.
    emit("addons/telemetry/svelte", web);
  }
  if (frontend.includes("solid")) {
    emit("addons/onesignal/web-sdk", `${web}/src/lib`);
    emit("addons/onesignal/solid", web);
  }
  if (frontend.includes("astro")) {
    emit("addons/onesignal/web-sdk", `${web}/src/lib`);
    emit("addons/onesignal/astro", web);
  }

  if (frontend.some((value) => ONESIGNAL_NATIVE_FRONTENDS.includes(value))) {
    emit("addons/onesignal/native", "apps/native");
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
  const onCloudflare = config.webDeploy === "cloudflare";
  const emit = (prefix: string, dest: string) =>
    processTemplatesFromPrefix(vfs, templates, prefix, dest, config);

  if (frontend.includes("next")) {
    emit("addons/telemetry/next", web);
    if (hasSentry) emit("addons/sentry/next", web);
    if (hasSentry && onCloudflare) emit("addons/sentry/next-cloudflare", web);
  }
  if (frontend.includes("tanstack-start")) {
    if (hasSentry) emit("addons/sentry/tanstack-start", web);
    if (hasSentry && onCloudflare) emit("addons/sentry/tanstack-start-cloudflare", web);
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
    if (onCloudflare) emit("addons/sentry/nuxt-cloudflare", web);
  }
  if (frontend.includes("svelte")) {
    emit("addons/telemetry/svelte", web);
    // Other adapters start the server SDK in hooks.server.ts instead.
    if (hasSentry && getSvelteKitSentryServerSetup(config) === "instrumentation") {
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
