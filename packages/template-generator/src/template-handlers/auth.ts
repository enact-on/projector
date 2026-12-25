import {
  AUTH_EMAIL_ADDONS,
  BETTER_AUTH_PLUGIN_ADDONS,
  type ProjectConfig,
  restrictsAppAccess,
} from "@better-t-stack/types";

import type { VirtualFileSystem } from "../core/virtual-fs";
import { type TemplateData, processSingleTemplate, processTemplatesFromPrefix } from "./utils";

export async function processAuthTemplates(
  vfs: VirtualFileSystem,
  templates: TemplateData,
  config: ProjectConfig,
): Promise<void> {
  if (!config.auth || config.auth === "none") return;

  const hasReactWeb = config.frontend.some((f) =>
    ["tanstack-router", "react-router", "tanstack-start", "next"].includes(f),
  );
  const hasNuxtWeb = config.frontend.includes("nuxt");
  const hasSvelteWeb = config.frontend.includes("svelte");
  const hasSolidWeb = config.frontend.includes("solid");
  const hasAstroWeb = config.frontend.includes("astro");
  const hasNativeBare = config.frontend.includes("native-bare");
  const hasUniwind = config.frontend.includes("native-uniwind");
  const hasUnistyles = config.frontend.includes("native-unistyles");
  const hasNative = hasNativeBare || hasUniwind || hasUnistyles;

  const authProvider = config.auth;

  if (config.backend === "convex" && authProvider === "clerk") {
    processTemplatesFromPrefix(
      vfs,
      templates,
      "auth/clerk/convex/backend",
      "packages/backend",
      config,
    );

    if (hasReactWeb) {
      const reactFramework = config.frontend.find((f) =>
        ["tanstack-router", "react-router", "tanstack-start", "next"].includes(f),
      );
      if (reactFramework) {
        processTemplatesFromPrefix(
          vfs,
          templates,
          `auth/clerk/convex/web/react/${reactFramework}`,
          "apps/web",
          config,
        );
      }
    }

    if (hasNative) {
      processTemplatesFromPrefix(
        vfs,
        templates,
        "auth/clerk/convex/native/base",
        "apps/native",
        config,
      );

      let nativeFramework = "";
      if (hasNativeBare) nativeFramework = "bare";
      else if (hasUniwind) nativeFramework = "uniwind";
      else if (hasUnistyles) nativeFramework = "unistyles";

      if (nativeFramework) {
        processTemplatesFromPrefix(
          vfs,
          templates,
          `auth/clerk/convex/native/${nativeFramework}`,
          "apps/native",
          config,
        );
      }
    }
    return;
  }

  if (config.backend === "convex" && authProvider === "better-auth") {
    processTemplatesFromPrefix(
      vfs,
      templates,
      "auth/better-auth/convex/backend",
      "packages/backend",
      config,
    );

    if (hasReactWeb) {
      processTemplatesFromPrefix(
        vfs,
        templates,
        "auth/better-auth/convex/web/react/base",
        "apps/web",
        config,
      );

      const reactFramework = config.frontend.find((f) =>
        ["tanstack-router", "react-router", "tanstack-start", "next"].includes(f),
      );
      if (reactFramework) {
        processTemplatesFromPrefix(
          vfs,
          templates,
          `auth/better-auth/convex/web/react/${reactFramework}`,
          "apps/web",
          config,
        );
      }
    }

    if (hasNative) {
      processTemplatesFromPrefix(
        vfs,
        templates,
        "auth/better-auth/convex/native/base",
        "apps/native",
        config,
      );

      let nativeFramework = "";
      if (hasNativeBare) nativeFramework = "bare";
      else if (hasUniwind) nativeFramework = "uniwind";
      else if (hasUnistyles) nativeFramework = "unistyles";

      if (nativeFramework) {
        processTemplatesFromPrefix(
          vfs,
          templates,
          `auth/better-auth/convex/native/${nativeFramework}`,
          "apps/native",
          config,
        );
      }
    }
    return;
  }

  if (config.backend !== "convex" && config.backend !== "none") {
    processTemplatesFromPrefix(
      vfs,
      templates,
      `auth/${authProvider}/server/base`,
      "packages/auth",
      config,
    );
    if (authProvider === "better-auth" && restrictsAppAccess(config)) {
      processSingleTemplate(
        vfs,
        templates,
        "auth/better-auth/server/access/src/app-access.ts",
        "packages/auth/src/app-access.ts",
        config,
      );
    }

    if (config.orm !== "none" && config.database !== "none") {
      processTemplatesFromPrefix(
        vfs,
        templates,
        `auth/${authProvider}/server/db/${config.orm}/${config.database}`,
        "packages/db",
        config,
      );
    }

    if (authProvider === "better-auth") {
      if (config.addons.some((addon) => AUTH_EMAIL_ADDONS.includes(addon))) {
        processTemplatesFromPrefix(
          vfs,
          templates,
          "auth/better-auth/server/addons/email",
          "packages/auth",
          config,
        );
      }
      if (config.addons.includes("auth-organization") && config.payments === "stripe") {
        processTemplatesFromPrefix(
          vfs,
          templates,
          "auth/better-auth/server/addons/billing",
          "packages/auth",
          config,
        );
      }
    }

    if (hasSolidWeb && authProvider === "better-auth") {
      processTemplatesFromPrefix(
        vfs,
        templates,
        "auth/better-auth/client/solid",
        "packages/auth",
        config,
      );
      processSingleTemplate(vfs, templates, "env/auth-client.ts", "apps/web/src/client.ts", config);
    }
  }

  if (hasReactWeb) {
    processTemplatesFromPrefix(
      vfs,
      templates,
      `auth/${authProvider}/web/react/base`,
      "apps/web",
      config,
    );

    const reactFramework = config.frontend.find((f) =>
      ["tanstack-router", "react-router", "tanstack-start", "next"].includes(f),
    );
    if (reactFramework) {
      processTemplatesFromPrefix(
        vfs,
        templates,
        `auth/${authProvider}/web/react/${reactFramework}`,
        "apps/web",
        config,
      );

      if (authProvider === "better-auth" && config.backend !== "convex") {
        processBetterAuthReactAddons(vfs, templates, config, reactFramework);
      }

      // Next.js pages resolve the session in the browser when Better Auth runs on a separate
      // server (its cookie is not visible to Next.js) or the app is a static desktop export.
      if (
        authProvider === "better-auth" &&
        reactFramework === "next" &&
        config.backend !== "convex" &&
        (config.backend !== "self" ||
          config.addons.some((addon) =>
            // The example feature's screens read the session in the browser on every backend.
            ["tauri", "electrobun", "example-feature"].includes(addon),
          ))
      ) {
        processTemplatesFromPrefix(
          vfs,
          templates,
          "auth/better-auth/web/react/next-browser-session",
          "apps/web",
          config,
        );
      }

      if (
        config.backend === "self" &&
        (reactFramework === "next" || reactFramework === "tanstack-start")
      ) {
        processTemplatesFromPrefix(
          vfs,
          templates,
          `auth/${authProvider}/fullstack/${reactFramework}`,
          "apps/web",
          config,
        );
      }
    }
  } else if (hasNuxtWeb) {
    if (config.backend === "self") {
      processTemplatesFromPrefix(
        vfs,
        templates,
        `auth/${authProvider}/fullstack/nuxt`,
        "apps/web",
        config,
      );
    }
    processTemplatesFromPrefix(vfs, templates, `auth/${authProvider}/web/nuxt`, "apps/web", config);
  } else if (hasSvelteWeb) {
    if (config.backend === "self" && authProvider === "better-auth") {
      processTemplatesFromPrefix(
        vfs,
        templates,
        `auth/${authProvider}/fullstack/svelte`,
        "apps/web",
        config,
      );
    }
    processTemplatesFromPrefix(
      vfs,
      templates,
      `auth/${authProvider}/web/svelte`,
      "apps/web",
      config,
    );
    if (authProvider === "better-auth") {
      const serverLoader =
        config.backend === "self" ||
        (config.webDeploy === config.serverDeploy &&
          ["vercel", "docker"].includes(config.webDeploy));
      processSingleTemplate(
        vfs,
        templates,
        "auth/better-auth/loaders/svelte/dashboard.ts",
        `apps/web/src/routes/dashboard/+page${serverLoader ? ".server" : ""}.ts`,
        config,
      );
    }
  } else if (hasSolidWeb) {
    if (config.backend === "self" && authProvider === "better-auth") {
      processTemplatesFromPrefix(
        vfs,
        templates,
        `auth/${authProvider}/fullstack/solid`,
        "apps/web",
        config,
      );
    }
    processTemplatesFromPrefix(
      vfs,
      templates,
      `auth/${authProvider}/web/solid`,
      "apps/web",
      config,
    );
  } else if (hasAstroWeb) {
    if (config.backend === "self" && authProvider === "better-auth") {
      processTemplatesFromPrefix(
        vfs,
        templates,
        `auth/${authProvider}/fullstack/astro`,
        "apps/web",
        config,
      );
    }
    processTemplatesFromPrefix(
      vfs,
      templates,
      `auth/${authProvider}/web/astro`,
      "apps/web",
      config,
    );
  }

  if (hasNative) {
    processTemplatesFromPrefix(
      vfs,
      templates,
      `auth/${authProvider}/native/base`,
      "apps/native",
      config,
    );

    let nativeFramework = "";
    if (hasNativeBare) nativeFramework = "bare";
    else if (hasUniwind) nativeFramework = "uniwind";
    else if (hasUnistyles) nativeFramework = "unistyles";

    if (nativeFramework) {
      processTemplatesFromPrefix(
        vfs,
        templates,
        `auth/${authProvider}/native/${nativeFramework}`,
        "apps/native",
        config,
      );
      if (authProvider === "better-auth") {
        processBetterAuthNativeAddons(vfs, templates, config, nativeFramework);
      }
    }
  }
}

/**
 * Copies the Expo screens for the Better Auth addons. They are written once against the small
 * kit in `ui/<framework>` (Screen, Section, Field, Action, ...), so each styling framework only
 * supplies that kit. The kit-based sign-in and sign-up replace the framework's default forms.
 * Passkeys and magic links stay web-only: Better Auth's passkey client needs browser WebAuthn,
 * and the Expo client only accepts a session from its own browser flow, not from an emailed link.
 */
function processBetterAuthNativeAddons(
  vfs: VirtualFileSystem,
  templates: TemplateData,
  config: ProjectConfig,
  nativeFramework: string,
): void {
  const { addons } = config;
  if (!addons.some((addon) => (BETTER_AUTH_PLUGIN_ADDONS as readonly string[]).includes(addon))) {
    return;
  }
  const verifiesEmail = addons.includes("auth-emails") || addons.includes("auth-email-otp");
  const prefix = "auth/better-auth/native-addons";
  const features = [
    `ui/${nativeFramework}`,
    "base",
    ...(addons.includes("auth-social") ? ["auth-social"] : []),
    ...(verifiesEmail ? ["verify-email", "forgot-password"] : []),
    // The /reset-password screen opened by emailed reset links.
    ...(addons.includes("auth-emails") ? ["auth-emails"] : []),
    ...(addons.includes("auth-two-factor") ? ["auth-two-factor"] : []),
    ...(addons.includes("auth-organization") ? ["auth-organization"] : []),
  ];
  for (const feature of features) {
    processTemplatesFromPrefix(vfs, templates, `${prefix}/${feature}`, "apps/native", config);
  }
}

const ALT_SIGN_IN_ADDONS = ["auth-social", "auth-magic-link", "auth-email-otp", "auth-passkey"];

/**
 * Copies the React UI for the Better Auth addons: shared components from `<feature>/base` and,
 * for features with pages, route wrappers from `<feature>/<router>`.
 */
function processBetterAuthReactAddons(
  vfs: VirtualFileSystem,
  templates: TemplateData,
  config: ProjectConfig,
  reactFramework: string,
): void {
  const { addons } = config;
  // auth-emails verifies addresses and resets passwords by link; auth-email-otp alone does both
  // by code. Either way the app gets /verify-email and /forgot-password.
  const verifiesEmail = addons.includes("auth-emails") || addons.includes("auth-email-otp");
  const features: Array<{ name: string; enabled: boolean; hasRoutes: boolean }> = [
    { name: "recaptcha", enabled: addons.includes("recaptcha"), hasRoutes: false },
    { name: "auth-social", enabled: addons.includes("auth-social"), hasRoutes: false },
    {
      name: "alt-sign-in",
      enabled: addons.some((addon) => ALT_SIGN_IN_ADDONS.includes(addon)),
      hasRoutes: false,
    },
    { name: "verify-email", enabled: verifiesEmail, hasRoutes: true },
    { name: "forgot-password", enabled: verifiesEmail, hasRoutes: true },
    // The /reset-password landing page for emailed reset links.
    { name: "auth-emails", enabled: addons.includes("auth-emails"), hasRoutes: true },
    { name: "auth-two-factor", enabled: addons.includes("auth-two-factor"), hasRoutes: true },
    { name: "auth-passkey", enabled: addons.includes("auth-passkey"), hasRoutes: false },
    {
      name: "settings",
      enabled: addons.some((addon) =>
        (BETTER_AUTH_PLUGIN_ADDONS as readonly string[]).includes(addon),
      ),
      hasRoutes: true,
    },
    { name: "auth-organization", enabled: addons.includes("auth-organization"), hasRoutes: true },
    {
      name: "org-billing",
      enabled: addons.includes("auth-organization") && config.payments === "stripe",
      hasRoutes: false,
    },
    { name: "auth-admin", enabled: addons.includes("auth-admin"), hasRoutes: true },
  ];

  for (const feature of features) {
    if (!feature.enabled) continue;
    const prefix = `auth/better-auth/addons/react/${feature.name}`;
    processTemplatesFromPrefix(vfs, templates, `${prefix}/base`, "apps/web", config);
    if (feature.hasRoutes) {
      processTemplatesFromPrefix(vfs, templates, `${prefix}/${reactFramework}`, "apps/web", config);
    }
  }
}
