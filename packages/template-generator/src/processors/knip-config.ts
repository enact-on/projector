import { NATIVE_FRONTENDS, type ProjectConfig } from "@better-t-stack/types";

import type { VirtualFileSystem } from "../core/virtual-fs";
import { usesInfraPackage } from "../utils/infra";
import { hasEnvCheck } from "./env-check";

/** React frontends whose routes are files under `src/routes`, wired up by `routeTree.gen.ts`. */
const TANSTACK_FRONTENDS = new Set(["tanstack-router", "tanstack-start"]);

/**
 * Imports of modules that are generated on the first dev or build run.
 * Knip's framework plugins already cover SvelteKit, Nuxt, Astro, Solid, Convex, Prisma
 * and Vite virtual modules, and knip reports ignore patterns that match nothing, so only the gaps
 * are listed.
 */
function getGeneratedModules(config: ProjectConfig): string[] {
  const patterns: string[] = [];
  if (config.frontend.some((value) => TANSTACK_FRONTENDS.has(value))) {
    patterns.push(String.raw`(^|/)routeTree\.gen$`);
  }
  if (config.frontend.includes("react-router")) patterns.push(String.raw`(^|/)\+types/`);
  return patterns;
}

export const KNIP_CONFIG_FILE = "knip.json";

export type KnipWorkspace = {
  entry?: string[];
  ignoreDependencies?: string[];
  ignoreIssues?: Record<string, string[]>;
  prisma?: boolean;
};

/** Workspaces whose knip defaults need help. */
type KnipWorkspaces = {
  "apps/web"?: KnipWorkspace;
  "apps/server"?: KnipWorkspace;
  "apps/native"?: KnipWorkspace;
  "packages/db"?: KnipWorkspace;
  "packages/i18n"?: KnipWorkspace;
  "packages/infra"?: KnipWorkspace;
};

type KnipConfig = {
  $schema: string;
  ignoreExportsUsedInFile: boolean;
  ignoreIssues?: Record<string, string[]>;
  ignoreUnresolved?: string[];
  rules: Record<string, "error" | "warn" | "off">;
  workspaces?: KnipWorkspaces;
};

const APPS = ["apps/web", "apps/server", "apps/native"] as const;

/** i18n libraries whose server demo (`apps/server/src/i18n-demo.ts`) no route serves. */
const UNROUTED_SERVER_DEMO = new Set<ProjectConfig["i18n"]>(["i18next", "wuchale"]);

/**
 * Apps with an env-check spec. `scripts/check-env.ts` loads each `src/env.schema.ts` through
 * a computed import that knip cannot follow. The root script is checked as well because
 * `add` only passes the addons being added.
 */
function getEnvSpecApps(vfs: VirtualFileSystem, config: ProjectConfig) {
  const scripts = vfs.readJson<{ scripts?: Record<string, string> }>("package.json")?.scripts;
  const envCheck =
    (hasEnvCheck(config) && !config.addons.includes("varlock")) ||
    (scripts?.["env:check"]?.includes("scripts/check-env") ?? false);
  if (!envCheck) return new Set<string>();
  return new Set<string>(APPS.filter((app) => vfs.exists(`${app}/package.json`)));
}

/** Whether apps/web already runs bundle-analyzer's config, for `add knip` on an existing project. */
function hasAnalyzeConfig(vfs: VirtualFileSystem): boolean {
  const scripts = vfs.readJson<{ scripts?: Record<string, string> }>(
    "apps/web/package.json",
  )?.scripts;
  return scripts?.analyze?.includes("vite.analyze.config.ts") ?? false;
}

/** Whether apps/web already serves OneSignal's worker, for `add knip` on an existing project. */
function hasOneSignalWorker(vfs: VirtualFileSystem): boolean {
  return (
    vfs.exists("apps/web/public/OneSignalSDKWorker.js") ||
    vfs.exists("apps/web/static/OneSignalSDKWorker.js")
  );
}

function getWorkspaces(vfs: VirtualFileSystem, config: ProjectConfig): KnipWorkspaces {
  const { frontend } = config;
  const workspaces: KnipWorkspaces = {};
  const envSpecApps = getEnvSpecApps(vfs, config);

  const isNative = (value: ProjectConfig["frontend"][number]) => NATIVE_FRONTENDS.includes(value);
  if (frontend.some((value) => value !== "none" && !isNative(value))) {
    // `src/env.ts` is the app's typed env module: imported where needed, and in
    // SvelteKit read by the framework itself.
    const entry = ["src/env.ts"];
    if (envSpecApps.has("apps/web")) entry.push("src/env.schema.ts");
    if (
      frontend.includes("react-router") &&
      (config.addons.includes("bundle-analyzer") || hasAnalyzeConfig(vfs))
    ) {
      // bundle-analyzer's config, which knip does not follow through `react-router build --config`.
      entry.push("vite.analyze.config.ts");
    }
    if (frontend.some((value) => TANSTACK_FRONTENDS.has(value))) {
      // Route files are entry points. Knip's router plugin only finds them through the
      // generated route tree, which does not exist before the first dev or build run.
      entry.push("src/routes/**/*.{ts,tsx}");
    }
    if (config.addons.includes("onesignal") || hasOneSignalWorker(vfs)) {
      // OneSignal's service worker is loaded by the browser from the site root, not imported.
      entry.push(`${frontend.includes("svelte") ? "static" : "public"}/OneSignalSDKWorker.js`);
    }
    if (frontend.includes("svelte")) {
      // `#lib` is the barrel SvelteKit scaffolds for `$lib`-style imports; it starts empty.
      entry.push("src/lib/index.ts");
      workspaces["apps/web"] = { entry, ignoreIssues: { "package.json": ["subpaths"] } };
    } else if (frontend.includes("next")) {
      // Next.js compiles with SWC, whose output imports @swc/helpers; no source does.
      workspaces["apps/web"] = { entry, ignoreDependencies: ["@swc/helpers"] };
    } else {
      workspaces["apps/web"] = { entry };
    }
  }

  if (frontend.some(isNative)) {
    // Knip's Expo plugin expects expo-updates whenever app.json leaves updates enabled.
    workspaces["apps/native"] = { ignoreDependencies: ["expo-updates"] };
    if (envSpecApps.has("apps/native")) workspaces["apps/native"].entry = ["src/env.schema.ts"];
  }

  const serverEntry: string[] = [];
  if (envSpecApps.has("apps/server")) serverEntry.push("src/env.schema.ts");
  if (UNROUTED_SERVER_DEMO.has(config.i18n) && vfs.exists("apps/server/src/i18n-demo.ts")) {
    // These libraries leave the server's demo for the app to route; nothing imports it yet.
    serverEntry.push("src/i18n-demo.ts");
  }
  if (serverEntry.length > 0) workspaces["apps/server"] = { entry: serverEntry };

  if (config.i18n !== "none" || vfs.exists("packages/i18n/package.json")) {
    // Every i18n library ships the translation scripts. Most run from package.json, but
    // `scripts/contract.ts` is the JSON contract the translate skill reads, imported by none.
    const entry = ["scripts/*.ts"];
    // Paraglide loads its compiler options from the inlang project directory; nothing imports them.
    if (
      config.i18n === "paraglide" ||
      vfs.exists("packages/i18n/project.inlang/paraglide.config.mjs")
    ) {
      entry.push("project.inlang/paraglide.config.mjs");
    }
    // i18next-cli reads its config from the package root (`i18n:extract`); nothing imports it.
    if (vfs.exists("packages/i18n/i18next.config.ts")) entry.push("i18next.config.ts");
    workspaces["packages/i18n"] = { entry };
  }

  if (config.orm === "prisma") {
    // Knip's Prisma plugin loads prisma.config.ts, which reads DATABASE_URL and fails
    // without a .env, so the config is listed as a plain entry instead.
    workspaces["packages/db"] = { entry: ["prisma.config.ts"], prisma: false };
  }

  // `create` writes this file before the infra package; `add` sees the package on disk.
  if (usesInfraPackage(config) || vfs.exists("packages/infra/alchemy.run.ts")) {
    // The Alchemy CLI loads the stack by its default file name; nothing imports it.
    workspaces["packages/infra"] = { entry: ["alchemy.run.ts"] };
  }

  return workspaces;
}

/**
 * `knip.json` with a workspace for a new app (`appDir`), the one the first app of its kind
 * gets (`workspace`, planned for apps/web, apps/server or apps/native). Undefined when the
 * project has no knip.json, the kind needs no settings, or the app already has a workspace.
 */
export function addKnipAppWorkspace(
  knipRaw: string | undefined,
  workspace: KnipWorkspace | undefined,
  appDir: string,
): string | undefined {
  if (knipRaw === undefined || workspace === undefined) return undefined;
  let knip: { workspaces?: { [dir: string]: KnipWorkspace } };
  try {
    knip = JSON.parse(knipRaw) as typeof knip;
  } catch {
    return undefined;
  }
  if (knip.workspaces?.[appDir] !== undefined) return undefined;
  knip.workspaces = { ...knip.workspaces, [appDir]: workspace };
  const indent = /^[ \t]+(?=")/m.exec(knipRaw)?.[0] ?? "  ";
  return `${JSON.stringify(knip, null, indent)}${knipRaw.endsWith("\n") ? "\n" : ""}`;
}

/**
 * Writes `knip.json`. Unused files, exports, unlisted dependencies, unresolved imports and
 * binaries fail `lint:unused`. Unused dependencies, exported types and duplicate exports are
 * warnings: apps declare the dependencies of the workspace packages they bundle, and
 * scaffolded modules export types and aliases on purpose.
 */
/**
 * The anti-slop addon's vendored Oxlint plugin. Knip follows `lint:slop` into it, and the
 * vendored helpers export more than the shipped rules use.
 */
const ANTI_SLOP_PLUGIN_GLOB = "tools/oxlint/anti-slop/**";

function hasAntiSlopPlugin(vfs: VirtualFileSystem, config: ProjectConfig): boolean {
  return config.addons.includes("anti-slop") || vfs.exists("tools/oxlint/anti-slop/index.ts");
}

/** Adds the anti-slop plugin's exception to an existing `knip.json` (`add anti-slop`). */
export function addAntiSlopToKnipConfig(vfs: VirtualFileSystem): void {
  const knip = vfs.readJson<{ ignoreIssues?: Record<string, string[]> }>(KNIP_CONFIG_FILE);
  if (!knip || knip.ignoreIssues?.[ANTI_SLOP_PLUGIN_GLOB]) return;
  vfs.writeJson(KNIP_CONFIG_FILE, {
    ...knip,
    ignoreIssues: { ...knip.ignoreIssues, [ANTI_SLOP_PLUGIN_GLOB]: ["exports"] },
  });
}

export function writeKnipConfig(vfs: VirtualFileSystem, config: ProjectConfig): void {
  const knip: KnipConfig = {
    $schema: "https://unpkg.com/knip@6/schema.json",
    ignoreExportsUsedInFile: true,
    rules: { dependencies: "warn", devDependencies: "warn", types: "warn", duplicates: "warn" },
  };
  const ignoreUnresolved = getGeneratedModules(config);
  if (ignoreUnresolved.length > 0) knip.ignoreUnresolved = ignoreUnresolved;
  if (hasAntiSlopPlugin(vfs, config)) knip.ignoreIssues = { [ANTI_SLOP_PLUGIN_GLOB]: ["exports"] };
  const workspaces = getWorkspaces(vfs, config);
  if (Object.keys(workspaces).length > 0) knip.workspaces = workspaces;
  vfs.writeJson("knip.json", knip);
}
