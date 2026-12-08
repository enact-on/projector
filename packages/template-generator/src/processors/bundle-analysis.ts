import type { Frontend, ProjectConfig } from "@better-t-stack/types";

import type { VirtualFileSystem } from "../core/virtual-fs";
import { getPackageManagerConfig } from "../post-process/package-configs";
import { addPackageDependency } from "../utils/add-deps";

type WebFrontend = Exclude<
  Frontend,
  "native-bare" | "native-uniwind" | "native-unistyles" | "none"
>;

type AnalyzerSetup = {
  /** Client JavaScript emitted by the production build. Globs that match nothing are skipped. */
  clientJs: string[];
  /** Brotli budget for that JavaScript with auth and the todo example, in kB. */
  budgetKb: number;
  /** The build command at the end of the app's `build` script, and its analyze counterpart. */
  build: RegExp;
  analyze: string;
  /** Analysis config written next to the app config, for frameworks without a built-in analyzer. */
  config?: "vite" | "astro";
};

const VITE_ANALYZE_CONFIG = "vite.analyze.config.ts";
const ASTRO_ANALYZE_CONFIG = "astro.analyze.config.mjs";
const REPORT = "stats/client.html";

// Budgets are the measured scaffold size plus about 30% headroom, rounded up to 25 kB.
const SETUPS = {
  "tanstack-router": {
    clientJs: ["dist/assets/*.js"],
    budgetKb: 275,
    build: /vite build$/,
    analyze: `vite build --config ${VITE_ANALYZE_CONFIG}`,
    config: "vite",
  },
  "tanstack-start": {
    clientJs: ["dist/client/assets/*.js"],
    budgetKb: 300,
    build: /vite build$/,
    analyze: `vite build --config ${VITE_ANALYZE_CONFIG}`,
    config: "vite",
  },
  "react-router": {
    clientJs: ["build/client/assets/*.js"],
    budgetKb: 325,
    build: /react-router build$/,
    analyze: `react-router build --config ${VITE_ANALYZE_CONFIG}`,
    config: "vite",
  },
  solid: {
    clientJs: [".output/public/assets/*.js", ".vercel/output/static/assets/*.js"],
    budgetKb: 150,
    build: /vite build$/,
    analyze: `vite build --config ${VITE_ANALYZE_CONFIG}`,
    config: "vite",
  },
  svelte: {
    // The client output before the adapter copies it, so it is the same for every adapter.
    clientJs: [".svelte-kit/output/client/_app/immutable/**/*.js"],
    budgetKb: 150,
    build: /vite build$/,
    analyze: `vite build --config ${VITE_ANALYZE_CONFIG}`,
    config: "vite",
  },
  astro: {
    clientJs: ["dist/client/_astro/*.js", "dist/_astro/*.js", ".vercel/output/static/_astro/*.js"],
    budgetKb: 50,
    build: /astro build$/,
    analyze: `astro build --config ${ASTRO_ANALYZE_CONFIG}`,
    config: "astro",
  },
  nuxt: {
    clientJs: [".output/public/_nuxt/*.js", ".vercel/output/static/_nuxt/*.js"],
    budgetKb: 350,
    build: /nuxt build$/,
    // Writes HTML reports and exits; plain `nuxt analyze` also serves them.
    analyze: "nuxt analyze --no-serve",
  },
  next: {
    clientJs: [".next/static/**/*.js"],
    budgetKb: 400,
    build: /next build$/,
    // Writes the analysis to .next/diagnostics/analyze and exits; plain `next analyze` serves
    // the interactive viewer.
    analyze: "next analyze --output",
  },
} satisfies Record<WebFrontend, AnalyzerSetup>;

/**
 * Client SDKs and screens measured on the TanStack Router + Hono scaffold, rounded up.
 * The newer entries are the measured brotli delta plus about 30%, rounded up to 5 kB.
 * Mastra runs on the server and adds nothing to the client. OneSignal and reCAPTCHA load
 * their SDKs from a CDN at runtime, so only their small loaders are counted.
 */
const ADDON_ALLOWANCE_KB = new Map<ProjectConfig["addons"][number], number>([
  ["sentry", 100],
  ["posthog", 125],
  ["onesignal", 5],
  ["recaptcha", 5],
  // +209 kB: assistant-ui primitives, markdown rendering and the AI SDK client.
  ["assistant-ui", 275],
  // +2.95 MB: CopilotKit's chat ships shiki (one lazy chunk per highlighted language) and
  // mermaid. Most of it loads only when a message needs it, but size-limit sums every chunk.
  ["copilotkit", 3850],
  ["auth-two-factor", 15],
  ["auth-organization", 10],
  ["auth-passkey", 10],
  ["auth-admin", 5],
  ["auth-emails", 5],
  ["auth-email-otp", 5],
  ["auth-magic-link", 5],
  ["auth-social", 5],
]);
/**
 * i18n runtimes. i18next with react-i18next was measured on the Next.js scaffold (+70 kB);
 * Paraglide compiles messages to plain functions, and the others are smaller runtimes.
 */
const I18N_ALLOWANCE_KB = new Map<NonNullable<ProjectConfig["i18n"]>, number>([["i18next", 75]]);
const DEFAULT_I18N_ALLOWANCE_KB = 25;

function getWebFrontend(config: ProjectConfig): WebFrontend | undefined {
  return config.frontend.find((value): value is WebFrontend => value in SETUPS);
}

/** Whether the generated project gets an `analyze` script (see hasTurbopackOnlyConflict). */
export function hasBundleAnalyzeScript(config: ProjectConfig): boolean {
  return !hasTurbopackOnlyConflict(config, "");
}

/** The brotli budget for all client JavaScript, in kB. */
export function getClientBudgetKb(config: ProjectConfig, frontend: WebFrontend): number {
  const addons = config.addons.reduce(
    (sum, addon) => sum + (ADDON_ALLOWANCE_KB.get(addon) ?? 0),
    0,
  );
  const i18n =
    config.i18n && config.i18n !== "none"
      ? (I18N_ALLOWANCE_KB.get(config.i18n) ?? DEFAULT_I18N_ALLOWANCE_KB)
      : 0;
  return SETUPS[frontend].budgetKb + addons + i18n;
}

function viteAnalyzeConfig(viteModule: string): string {
  return `// \`analyze\` builds the app with this config: the app's own vite.config.ts plus a treemap
// of the client bundle in ${REPORT}. Production builds are unaffected.
import { visualizer } from "rollup-plugin-visualizer";
import {
  defineConfig,
  mergeConfig,
  type ConfigEnv,
  type Plugin,
  type UserConfig,
  type UserConfigExport,
} from "${viteModule}";

import viteConfig from "./vite.config";

/** Resolves the app's config, whether vite.config.ts exports an object or a function. */
function resolveAppConfig(
  config: UserConfigExport,
  env: ConfigEnv,
): UserConfig | Promise<UserConfig> {
  return typeof config === "function" ? config(env) : config;
}

const report: Plugin = {
  ...(visualizer({
    filename: "${REPORT}",
    template: "treemap",
    title: "Client bundle",
    gzipSize: true,
    brotliSize: true,
  }) as Plugin),
  // SSR frameworks also build a server environment; only the client ships to browsers.
  applyToEnvironment: (environment) => environment.name === "client",
};

export default defineConfig(async (env) =>
  mergeConfig(await resolveAppConfig(viteConfig, env), {
    plugins: [report],
  }),
);
`;
}

const ASTRO_CONFIG = `// \`analyze\` builds the site with this config: the site's own astro.config.mjs plus a
// treemap of the client bundle in ${REPORT}. Production builds are unaffected.
import { visualizer } from "rollup-plugin-visualizer";
import { defineConfig } from "astro/config";

import appConfig from "./astro.config.mjs";

const report = {
  ...visualizer({
    filename: "${REPORT}",
    template: "treemap",
    title: "Client bundle",
    gzipSize: true,
    brotliSize: true,
  }),
  // Astro also builds a server environment; only the client ships to browsers.
  applyToEnvironment: (environment) => environment.name === "client",
};

export default defineConfig({
  ...appConfig,
  vite: { ...appConfig.vite, plugins: [...(appConfig.vite?.plugins ?? []), report] },
});
`;

type KnipJson = { workspaces?: Record<string, { entry?: string[] }> };

/**
 * Knip does not follow `react-router build --config`, so an existing knip.json (from the
 * knip addon, added earlier) gets the analysis config as an apps/web entry.
 */
function addKnipEntry(vfs: VirtualFileSystem, entry: string): void {
  const knip = vfs.readJson<KnipJson>("knip.json");
  if (!knip) return;
  const workspaces = knip.workspaces ?? {};
  const web = workspaces["apps/web"] ?? {};
  if (web.entry?.includes(entry)) return;
  vfs.writeJson("knip.json", {
    ...knip,
    workspaces: { ...workspaces, "apps/web": { ...web, entry: [...(web.entry ?? []), entry] } },
  });
}

type AnalyzerScripts = { size: string; analyze?: string };

type WebPackageJson = {
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

function usesVitePlus(vfs: VirtualFileSystem, config: ProjectConfig, pkg: WebPackageJson): boolean {
  return (
    config.addons.includes("vite-plus") ||
    vfs.readFile("apps/web/vite.config.ts")?.includes('from "vite-plus"') === true ||
    Boolean(pkg.dependencies?.["vite-plus"] ?? pkg.devDependencies?.["vite-plus"])
  );
}

/**
 * Next.js's analyzer only supports Turbopack, and Paraglide builds Next.js with webpack.
 * The budget still applies; only the treemap is unavailable.
 */
function hasTurbopackOnlyConflict(config: ProjectConfig, build: string): boolean {
  return (
    config.frontend.includes("next") && (config.i18n === "paraglide" || build.includes("--webpack"))
  );
}

/**
 * Adds client bundle analysis and a size budget to apps/web:
 * - `analyze` writes a treemap of the client bundle. Vite frameworks and Astro use
 *   rollup-plugin-visualizer through a separate config; Next.js and Nuxt use their own analyzers.
 * - `size` builds the app and fails when its client JavaScript exceeds `.size-limit.json`.
 * Root scripts delegate through the package manager, so they need no task runner config.
 */
export function writeBundleAnalysis(vfs: VirtualFileSystem, config: ProjectConfig): void {
  const frontend = getWebFrontend(config);
  const pkgPath = "apps/web/package.json";
  const pkg = vfs.readJson<WebPackageJson>(pkgPath);
  const build = pkg?.scripts?.build;
  if (!frontend || !pkg || !build) return;

  const setup: AnalyzerSetup = SETUPS[frontend];
  const scripts: AnalyzerScripts = { size: `${config.packageManager} run build && size-limit` };
  if (setup.build.test(build) && !hasTurbopackOnlyConflict(config, build)) {
    scripts.analyze = build.replace(setup.build, setup.analyze);
  }

  const devDependencies: Parameters<typeof addPackageDependency>[0]["devDependencies"] = [
    "size-limit",
    "@size-limit/file",
  ];
  if (setup.config) {
    devDependencies.push("rollup-plugin-visualizer");
    vfs.writeFile(
      setup.config === "vite"
        ? `apps/web/${VITE_ANALYZE_CONFIG}`
        : `apps/web/${ASTRO_ANALYZE_CONFIG}`,
      setup.config === "vite"
        ? viteAnalyzeConfig(usesVitePlus(vfs, config, pkg) ? "vite-plus" : "vite")
        : ASTRO_CONFIG,
    );
    // Keeps reports out of git without touching the app's own .gitignore.
    vfs.writeFile("apps/web/stats/.gitignore", "*\n!.gitignore\n");
  }

  vfs.writeJson("apps/web/.size-limit.json", [
    {
      name: "Client JavaScript (all chunks, brotli)",
      path: setup.clientJs,
      limit: `${getClientBudgetKb(config, frontend)} kB`,
    },
  ]);

  vfs.writeJson(pkgPath, { ...pkg, scripts: { ...pkg.scripts, ...scripts } });
  if (scripts.analyze?.includes("react-router build")) addKnipEntry(vfs, VITE_ANALYZE_CONFIG);
  addPackageDependency({ vfs, packagePath: pkgPath, devDependencies });

  const root = vfs.readJson<{ scripts?: Record<string, string> }>("package.json");
  if (!root) return;
  const pm = getPackageManagerConfig(config.packageManager, {
    hasTurborepo: false,
    hasNx: false,
    hasVitePlus: false,
  });
  const rootScripts: AnalyzerScripts = { size: pm.filter("web", "size") };
  if (scripts.analyze) rootScripts.analyze = pm.filter("web", "analyze");
  vfs.writeJson("package.json", { ...root, scripts: { ...root.scripts, ...rootScripts } });
}
