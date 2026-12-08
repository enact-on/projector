/**
 * Testing addons
 *
 * - `vitest`: unit tests with coverage (@vitest/coverage-v8) for the web app,
 *   the API server and the shared API package. Plain Vite + Vitest, each
 *   workspace owning its own `vitest.config.ts` (Vitest 5 no longer searches
 *   parent directories for a config).
 * - `playwright`: browser end-to-end tests for the web app, booting its dev
 *   server through Playwright's `webServer`.
 *
 * Files are generated here rather than from Handlebars templates because their
 * content depends on what the rest of the pipeline already wrote (which
 * workspaces exist, which routes the API exposes).
 */

import type { ProjectConfig } from "@better-t-stack/types";

import type { JsonValue } from "../core/json-types";
import type { VirtualFileSystem } from "../core/virtual-fs";
import { addPackageDependency, type AvailableDependencies } from "../utils/add-deps";
import { getPortlessNames } from "./portless";

type PackageJson = {
  scripts?: Record<string, string>;
  [key: string]: JsonValue | undefined;
};

const WEB_DIR = "apps/web";
const SERVER_DIR = "apps/server";
const API_DIR = "packages/api";

const REACT_FRONTENDS = ["next", "tanstack-router", "react-router", "tanstack-start"] as const;
const SERVER_BACKENDS = ["hono", "express", "fastify", "elysia", "nitro"] as const;

export type WebTestKind = "react" | "solid" | "svelte" | "nuxt" | "astro";

export const VITEST_SCRIPTS = {
  test: "vitest run",
  "test:watch": "vitest",
  "test:coverage": "vitest run --coverage",
} as const;

export function getWebTestKind(frontend: ProjectConfig["frontend"]): WebTestKind | undefined {
  if (frontend.some((item) => (REACT_FRONTENDS as readonly string[]).includes(item))) {
    return "react";
  }
  if (frontend.includes("solid")) return "solid";
  if (frontend.includes("svelte")) return "svelte";
  if (frontend.includes("nuxt")) return "nuxt";
  if (frontend.includes("astro")) return "astro";
  return undefined;
}

/** Dev server port of the generated web app, matching its framework default. */
export function getWebDevPort(frontend: ProjectConfig["frontend"]): number {
  if (frontend.includes("react-router") || frontend.includes("svelte")) return 5173;
  if (frontend.includes("astro")) return 4321;
  return 3001;
}

/**
 * Applies the testing addons in `addonsToApply` (defaults to every selected
 * addon). `config.addons` stays the full addon set so root scripts pick the
 * right task runner when addons are added to an existing project.
 */
export function processTestingAddons(
  vfs: VirtualFileSystem,
  config: ProjectConfig,
  addonsToApply: readonly string[] = config.addons,
): void {
  const applyVitest = addonsToApply.includes("vitest");
  const applyPlaywright = addonsToApply.includes("playwright");
  if (applyVitest) processVitest(vfs, config);
  if (applyPlaywright) processPlaywright(vfs, config);
  if (applyVitest || applyPlaywright) {
    processRootTestScripts(vfs, config, addonsToApply);
  }
}

/**
 * Adds the testing tasks to an existing turbo.json / nx.json. New projects get
 * them from the turbo and nx generators; `add` patches what is on disk so user
 * edits to those files survive.
 */
export function patchTestingTaskRunnerConfig(
  vfs: VirtualFileSystem,
  addonsToApply: readonly string[],
): void {
  const turbo = vfs.readJson<{ tasks?: Record<string, JsonValue> }>("turbo.json");
  if (turbo?.tasks) {
    turbo.tasks = { ...getTestingTurboTasks(addonsToApply), ...turbo.tasks };
    vfs.writeFile("turbo.json", JSON.stringify(turbo, null, "	"));
  }

  const nx = vfs.readJson<{ targetDefaults?: Record<string, JsonValue> }>("nx.json");
  if (nx?.targetDefaults) {
    nx.targetDefaults = { ...getTestingNxTargets(addonsToApply), ...nx.targetDefaults };
    vfs.writeFile("nx.json", JSON.stringify(nx, null, "	"));
  }
}

// ---------------------------------------------------------------------------
// Vitest
// ---------------------------------------------------------------------------

function processVitest(vfs: VirtualFileSystem, config: ProjectConfig): void {
  const webKind = getWebTestKind(config.frontend);
  if (webKind && vfs.exists(`${WEB_DIR}/package.json`)) {
    setupWebVitest(vfs, webKind);
  }

  if (
    (SERVER_BACKENDS as readonly string[]).includes(config.backend) &&
    vfs.exists(`${SERVER_DIR}/package.json`)
  ) {
    setupServerVitest(vfs, config);
  }

  if (
    (config.api === "trpc" || config.api === "orpc") &&
    vfs.exists(`${API_DIR}/package.json`) &&
    vfs.exists(`${API_DIR}/src/routers/index.ts`)
  ) {
    setupApiVitest(vfs, config);
  }

  appendGitignoreEntries(vfs, ".gitignore", ["# Vitest", "coverage", ".vitest"]);
}

function addVitestScripts(vfs: VirtualFileSystem, packagePath: string, passWithNoTests = false) {
  const pkg = vfs.readJson<PackageJson>(packagePath);
  if (!pkg) return;
  const suffix = passWithNoTests ? " --passWithNoTests" : "";
  pkg.scripts = {
    ...pkg.scripts,
    test: `${VITEST_SCRIPTS.test}${suffix}`,
    "test:watch": `${VITEST_SCRIPTS["test:watch"]}${suffix}`,
    "test:coverage": `${VITEST_SCRIPTS["test:coverage"]}${suffix}`,
  };
  vfs.writeJson(packagePath, pkg);
}

function coverageBlock(include: string[]): string {
  return `    coverage: {
      provider: "v8",
      include: ${JSON.stringify(include)},
      reporter: ["text", "html", "json-summary"],
    },`;
}

function setupWebVitest(vfs: VirtualFileSystem, kind: WebTestKind): void {
  const devDependencies: AvailableDependencies[] = ["vitest", "@vitest/coverage-v8"];

  if (kind === "react") {
    devDependencies.push("@testing-library/react", "@testing-library/dom", "jsdom");
    if (!hasDependency(vfs, `${WEB_DIR}/package.json`, "@vitejs/plugin-react")) {
      devDependencies.push("@vitejs/plugin-react");
    }
  }

  addPackageDependency({ vfs, packagePath: `${WEB_DIR}/package.json`, devDependencies });
  addVitestScripts(vfs, `${WEB_DIR}/package.json`);
  vfs.writeFile(`${WEB_DIR}/vitest.config.ts`, generateWebVitestConfig(kind));

  if (kind === "react") {
    const loaderPath = `${WEB_DIR}/src/components/loader.tsx`;
    if (vfs.exists(loaderPath)) {
      vfs.writeFile(`${WEB_DIR}/src/components/loader.test.tsx`, REACT_LOADER_TEST);
    } else {
      vfs.writeFile(`${WEB_DIR}/src/lib/example.test.ts`, EXAMPLE_UNIT_TEST);
    }
    return;
  }

  const exampleTestPath =
    kind === "nuxt" ? `${WEB_DIR}/test/unit/example.test.ts` : `${WEB_DIR}/src/lib/example.test.ts`;
  vfs.writeFile(exampleTestPath, EXAMPLE_UNIT_TEST);
}

export function generateWebVitestConfig(kind: WebTestKind): string {
  if (kind === "react") {
    return `import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// Standalone test config: the app's framework plugins (router codegen, SSR,
// deploy adapters) are not needed to unit test components.
export default defineConfig({
  plugins: [react()],
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
${coverageBlock(["src/**/*.{ts,tsx}"])}
  },
});
`;
  }

  const include =
    kind === "nuxt" ? ["app/**/*.test.ts", "test/**/*.test.ts"] : ["src/**/*.test.ts"];
  const coverageInclude =
    kind === "nuxt" ? ["app/**/*.ts"] : kind === "solid" ? ["src/**/*.{ts,tsx}"] : ["src/**/*.ts"];

  return `import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    environment: "node",
    include: ${JSON.stringify(include)},
${coverageBlock(coverageInclude)}
  },
});
`;
}

function setupServerVitest(vfs: VirtualFileSystem, config: ProjectConfig): void {
  addPackageDependency({
    vfs,
    packagePath: `${SERVER_DIR}/package.json`,
    devDependencies: ["vitest", "@vitest/coverage-v8"],
  });

  const indexContent = vfs.readFile(`${SERVER_DIR}/src/index.ts`) ?? "";
  const canTestApp = canTestHonoApp(config, indexContent);
  // Nitro keeps its sources under `server/` (routes, middleware) instead of `src/`.
  const sourceDir = config.backend === "nitro" ? "server" : "src";

  addVitestScripts(vfs, `${SERVER_DIR}/package.json`, !canTestApp);
  vfs.writeFile(
    `${SERVER_DIR}/vitest.config.ts`,
    `import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["${sourceDir}/**/*.test.ts"],
${coverageBlock([`${sourceDir}/**/*.ts`])}
  },
});
`,
  );

  if (canTestApp) {
    vfs.writeFile(`${SERVER_DIR}/src/index.test.ts`, HONO_APP_TEST);
  }
}

/**
 * The Hono app on Bun exports the app without binding a port, so a test can
 * drive it through `app.request()`. Node and Workers entries start serving on
 * import, and Express/Fastify/Elysia listen on import too.
 */
function canTestHonoApp(config: ProjectConfig, indexContent: string): boolean {
  return (
    config.backend === "hono" &&
    config.runtime === "bun" &&
    config.database !== "mongodb" &&
    /export default app;/.test(indexContent) &&
    /app\.get\("\/", \(c\) => \{\s*return c\.text\("OK"\);/.test(indexContent)
  );
}

function setupApiVitest(vfs: VirtualFileSystem, config: ProjectConfig): void {
  addPackageDependency({
    vfs,
    packagePath: `${API_DIR}/package.json`,
    devDependencies: ["vitest", "@vitest/coverage-v8"],
  });
  addVitestScripts(vfs, `${API_DIR}/package.json`);

  vfs.writeFile(
    `${API_DIR}/vitest.config.ts`,
    `import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
${coverageBlock(["src/**/*.ts"])}
  },
});
`,
  );

  const routerSource = vfs.readFile(`${API_DIR}/src/routers/index.ts`) ?? "";
  const hasPrivateData =
    config.auth === "better-auth" && /privateData:\s*protectedProcedure/.test(routerSource);
  const hasContextType = /export type Context\b/.test(
    vfs.readFile(`${API_DIR}/src/context.ts`) ?? "",
  );

  vfs.writeFile(
    `${API_DIR}/src/routers/index.test.ts`,
    config.api === "trpc"
      ? generateTrpcRouterTest(hasPrivateData, hasContextType)
      : generateOrpcRouterTest(hasPrivateData, hasContextType),
  );

  // The oRPC API package is a composite project whose `tsc -b` emits
  // declarations for its consumers; keep tests out of that build output.
  if (config.api === "orpc") {
    const tsconfigPath = `${API_DIR}/tsconfig.json`;
    const tsconfig = vfs.readJson<{ include?: string[]; exclude?: string[] }>(tsconfigPath);
    if (tsconfig?.include) {
      const exclude = new Set(tsconfig.exclude ?? []);
      exclude.add("src/**/*.test.ts");
      tsconfig.exclude = [...exclude];
      vfs.writeJson(tsconfigPath, tsconfig);
    }
  }
}

function contextLines(hasContextType: boolean, routerType: string): string {
  return hasContextType
    ? `import type { Context } from "../context";`
    : `type Context = ${routerType};`;
}

export function generateTrpcRouterTest(hasPrivateData: boolean, hasContextType: boolean): string {
  return `import { describe, expect, it } from "vitest";

${contextLines(hasContextType, "Parameters<typeof appRouter.createCaller>[0]")}
import { appRouter } from "./index";

// Procedures are called in-process with a hand-built context, so no server,
// database connection or session is needed.
function createCaller(context: Partial<Context> = {}) {
  return appRouter.createCaller({ session: null, ...context } as unknown as Context);
}

describe("appRouter", () => {
  it("reports a healthy API", async () => {
    await expect(createCaller().healthCheck()).resolves.toBe("OK");
  });
${
  hasPrivateData
    ? `
  it("rejects private data without a session", async () => {
    await expect(createCaller().privateData()).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });
`
    : ""
}});
`;
}

export function generateOrpcRouterTest(hasPrivateData: boolean, hasContextType: boolean): string {
  return `import { createRouterClient } from "@orpc/server";
import { describe, expect, it } from "vitest";

${contextLines(hasContextType, "Record<string, unknown>")}
import { appRouter } from "./index";

// Procedures are called in-process with a hand-built context, so no server,
// database connection or session is needed.
function createClient(context: Partial<Context> = {}) {
  return createRouterClient(appRouter, {
    context: { session: null, ...context } as unknown as Context,
  });
}

describe("appRouter", () => {
  it("reports a healthy API", async () => {
    await expect(createClient().healthCheck()).resolves.toBe("OK");
  });
${
  hasPrivateData
    ? `
  it("rejects private data without a session", async () => {
    await expect(createClient().privateData()).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });
`
    : ""
}});
`;
}

const REACT_LOADER_TEST = `import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import Loader from "./loader";

afterEach(() => {
  cleanup();
});

describe("Loader", () => {
  it("renders a spinning indicator", () => {
    const { container } = render(<Loader />);

    expect(container.querySelector(".animate-spin")).not.toBeNull();
  });
});
`;

const EXAMPLE_UNIT_TEST = `import { describe, expect, it } from "vitest";

// Example unit test. Put tests next to the modules they cover as \`*.test.ts\`.
function formatGreeting(name: string) {
  return \`Hello, \${name.trim() || "world"}!\`;
}

describe("formatGreeting", () => {
  it("greets by name", () => {
    expect(formatGreeting("Ada")).toBe("Hello, Ada!");
  });

  it("falls back for blank names", () => {
    expect(formatGreeting("  ")).toBe("Hello, world!");
  });
});
`;

const HONO_APP_TEST = `import { describe, expect, it } from "vitest";

import app from "./index";

// Hono apps handle requests in-process through \`app.request()\`, so the test
// needs no running server. Environment variables are read from .env.
describe("server", () => {
  it("responds on the health route", async () => {
    const response = await app.request("/");

    expect(response.status).toBe(200);
    await expect(response.text()).resolves.toBe("OK");
  });
});
`;

// ---------------------------------------------------------------------------
// Playwright
// ---------------------------------------------------------------------------

function processPlaywright(vfs: VirtualFileSystem, config: ProjectConfig): void {
  const webPkgPath = `${WEB_DIR}/package.json`;
  if (!getWebTestKind(config.frontend) || !vfs.exists(webPkgPath)) return;

  addPackageDependency({ vfs, packagePath: webPkgPath, devDependencies: ["@playwright/test"] });

  const pkg = vfs.readJson<PackageJson>(webPkgPath);
  if (pkg) {
    pkg.scripts = {
      ...pkg.scripts,
      "test:e2e": "playwright test",
      "test:e2e:ui": "playwright test --ui",
      "test:e2e:install": "playwright install --with-deps chromium",
    };
    vfs.writeJson(webPkgPath, pkg);
  }

  vfs.writeFile(`${WEB_DIR}/playwright.config.ts`, generatePlaywrightConfig(config));
  vfs.writeFile(`${WEB_DIR}/e2e/home.spec.ts`, PLAYWRIGHT_HOME_SPEC);
  appendGitignoreEntries(vfs, ".gitignore", [
    "# Playwright",
    "test-results",
    "playwright-report",
    "blob-report",
    "playwright/.cache",
  ]);
}

export function generatePlaywrightConfig(config: ProjectConfig): string {
  const devCommand = `${config.packageManager} run dev`;
  const defaultBaseUrl = config.portless
    ? `https://${getPortlessNames(config.projectName).web}.localhost`
    : `http://localhost:${getWebDevPort(config.frontend)}`;

  return `import { defineConfig, devices } from "@playwright/test";

// Point PLAYWRIGHT_BASE_URL at a deployed app to test it instead of a local
// dev server.
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? ${JSON.stringify(defaultBaseUrl)};
const isCI = Boolean(process.env.CI);

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 2 : 0,
  workers: isCI ? 1 : undefined,
  reporter: isCI ? "github" : "html",
  use: {
    baseURL,
    trace: "on-first-retry",${config.portless ? "\n    ignoreHTTPSErrors: true," : ""}
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : {
        command: ${JSON.stringify(devCommand)},
        url: baseURL,
        reuseExistingServer: !isCI,
        timeout: 120_000,${config.portless ? "\n        ignoreHTTPSErrors: true," : ""}
      },
});
`;
}

const PLAYWRIGHT_HOME_SPEC = `import { expect, test } from "@playwright/test";

test("home page renders", async ({ page }) => {
  const response = await page.goto("/");

  expect(response?.ok()).toBe(true);
  await expect(page.locator("body")).toBeVisible();
});
`;

// ---------------------------------------------------------------------------
// Root scripts
// ---------------------------------------------------------------------------

type RunAll = (script: string) => string;
type RunOne = (workspace: string, script: string) => string;

interface WorkspaceRunners {
  all: RunAll;
  one: RunOne;
}

function getRunners(config: ProjectConfig): WorkspaceRunners {
  if (config.addons.includes("turborepo")) {
    return {
      all: (script) => `turbo run ${script}`,
      one: (workspace, script) => `turbo run ${script} -F ${workspace}`,
    };
  }
  if (config.addons.includes("nx")) {
    return {
      all: (script) => `nx run-many -t ${script}`,
      one: (workspace, script) => `nx run-many -t ${script} --projects=${workspace}`,
    };
  }
  if (config.addons.includes("vite-plus")) {
    return {
      all: (script) => `vp run -r ${script}`,
      one: (workspace, script) => `vp run --filter ${workspace} ${script}`,
    };
  }
  switch (config.packageManager) {
    case "pnpm":
      return {
        all: (script) => `pnpm -r --if-present ${script}`,
        one: (workspace, script) => `pnpm --filter ${workspace} ${script}`,
      };
    case "npm":
      return {
        all: (script) => `npm run ${script} --workspaces --if-present`,
        one: (workspace, script) => `npm run ${script} --workspace ${workspace}`,
      };
    default:
      return {
        all: (script) => `bun run --filter '*' ${script}`,
        one: (workspace, script) => `bun run --filter ${workspace} ${script}`,
      };
  }
}

function processRootTestScripts(
  vfs: VirtualFileSystem,
  config: ProjectConfig,
  addonsToApply: readonly string[],
): void {
  const pkg = vfs.readJson<PackageJson>("package.json");
  if (!pkg) return;

  const runners = getRunners(config);
  const scripts = { ...pkg.scripts };

  if (addonsToApply.includes("vitest")) {
    scripts.test = runners.all("test");
    scripts["test:coverage"] = runners.all("test:coverage");
  }

  if (addonsToApply.includes("playwright") && vfs.exists(`${WEB_DIR}/playwright.config.ts`)) {
    scripts["test:e2e"] = runners.one("web", "test:e2e");
  }

  pkg.scripts = scripts;
  vfs.writeJson("package.json", pkg);
}

// ---------------------------------------------------------------------------
// Task runner definitions (used by the turbo and nx generators)
// ---------------------------------------------------------------------------

type TestingTask = {
  inputs?: string[];
  outputs?: string[];
  cache?: boolean;
  persistent?: boolean;
  continuous?: boolean;
};

const VITEST_TURBO_TASKS = {
  test: { inputs: ["$TURBO_DEFAULT$", ".env*"], outputs: [] },
  "test:coverage": { inputs: ["$TURBO_DEFAULT$", ".env*"], outputs: ["coverage/**"] },
  "test:watch": { cache: false, persistent: true },
} satisfies Record<string, TestingTask>;

const PLAYWRIGHT_TURBO_TASKS = {
  "test:e2e": { cache: false },
} satisfies Record<string, TestingTask>;

const VITEST_NX_TARGETS = {
  test: { inputs: ["default", "^default"], cache: true },
  "test:coverage": {
    inputs: ["default", "^default"],
    outputs: ["{projectRoot}/coverage"],
    cache: true,
  },
  "test:watch": { cache: false, continuous: true },
} satisfies Record<string, TestingTask>;

const PLAYWRIGHT_NX_TARGETS = {
  "test:e2e": { cache: false },
} satisfies Record<string, TestingTask>;

/** Test tasks a task runner config gains from the testing addons. */
interface TestingTasks {
  test?: TestingTask;
  "test:coverage"?: TestingTask;
  "test:watch"?: TestingTask;
  "test:e2e"?: TestingTask;
}

export function getTestingTurboTasks(addons: readonly string[]): TestingTasks {
  const tasks: TestingTasks = {};
  if (addons.includes("vitest")) Object.assign(tasks, VITEST_TURBO_TASKS);
  if (addons.includes("playwright")) Object.assign(tasks, PLAYWRIGHT_TURBO_TASKS);
  return tasks;
}

export function getTestingNxTargets(addons: readonly string[]): TestingTasks {
  const targets: TestingTasks = {};
  if (addons.includes("vitest")) Object.assign(targets, VITEST_NX_TARGETS);
  if (addons.includes("playwright")) Object.assign(targets, PLAYWRIGHT_NX_TARGETS);
  return targets;
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function hasDependency(vfs: VirtualFileSystem, packagePath: string, name: string): boolean {
  const pkg = vfs.readJson<{
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  }>(packagePath);
  return Boolean(pkg?.dependencies?.[name] || pkg?.devDependencies?.[name]);
}

function appendGitignoreEntries(vfs: VirtualFileSystem, path: string, entries: string[]): void {
  const content = vfs.readFile(path);
  if (content === undefined) return;
  const existing = new Set(content.split("\n").map((line) => line.trim()));
  const missing = entries.filter((entry) => entry.startsWith("#") || !existing.has(entry));
  if (missing.every((entry) => entry.startsWith("#"))) return;
  const base = content.endsWith("\n") ? content : `${content}\n`;
  vfs.writeFile(path, `${base}\n${missing.join("\n")}\n`);
}
