/**
 * Testing addons
 *
 * - `vitest`: tests with coverage (@vitest/coverage-v8) for the web app (component
 *   tests: Testing Library for React, Solid and Svelte, @nuxt/test-utils for
 *   Nuxt, the Container API for Astro), the API server and the shared API package. Plain Vite + Vitest, each
 *   workspace owning its own `vitest.config.ts` (Vitest 5 no longer searches
 *   parent directories for a config).
 * - `playwright`: browser end-to-end tests for the web app (see `playwright.ts`).
 *
 * Files are generated here rather than from Handlebars templates because their
 * content depends on what the rest of the pipeline already wrote (which
 * workspaces exist, which routes the API exposes).
 */

import type { ProjectConfig } from "@better-t-stack/types";

import type { JsonValue } from "../core/json-types";
import type { VirtualFileSystem } from "../core/virtual-fs";
import { addPackageDependency, type AvailableDependencies } from "../utils/add-deps";
import { processPlaywright } from "./playwright";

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

/** Devtools each framework's component tests need on top of Vitest. */
const WEB_TEST_DEPENDENCIES = {
  react: ["@testing-library/react", "@testing-library/dom", "jsdom"],
  solid: ["@solidjs/testing-library", "@testing-library/dom", "jsdom"],
  svelte: ["@testing-library/svelte", "@testing-library/dom", "jsdom"],
  nuxt: ["@nuxt/test-utils", "@vue/test-utils", "happy-dom"],
  // Astro renders components to HTML strings through its Container API.
  astro: [],
} satisfies Record<WebTestKind, AvailableDependencies[]>;

/** The generated component each framework's sample test renders, and that test. */
const WEB_COMPONENT_TESTS = {
  react: {
    component: `${WEB_DIR}/src/components/loader.tsx`,
    test: `${WEB_DIR}/src/components/loader.test.tsx`,
  },
  solid: {
    component: `${WEB_DIR}/src/components/loader.tsx`,
    test: `${WEB_DIR}/src/components/loader.test.tsx`,
  },
  svelte: {
    component: `${WEB_DIR}/src/components/Header.svelte`,
    test: `${WEB_DIR}/src/components/Header.test.ts`,
  },
  nuxt: {
    component: `${WEB_DIR}/app/components/Header.vue`,
    test: `${WEB_DIR}/test/nuxt/header.test.ts`,
  },
  astro: {
    component: `${WEB_DIR}/src/components/Header.astro`,
    test: `${WEB_DIR}/src/components/Header.test.ts`,
  },
} satisfies Record<WebTestKind, { component: string; test: string }>;

function setupWebVitest(vfs: VirtualFileSystem, kind: WebTestKind): void {
  const devDependencies: AvailableDependencies[] = [
    "vitest",
    "@vitest/coverage-v8",
    // The config finds the tests that need isolation with Node's own modules.
    "@types/node",
    ...WEB_TEST_DEPENDENCIES[kind],
  ];
  if (kind === "react" && !hasDependency(vfs, `${WEB_DIR}/package.json`, "@vitejs/plugin-react")) {
    devDependencies.push("@vitejs/plugin-react");
  }

  addPackageDependency({ vfs, packagePath: `${WEB_DIR}/package.json`, devDependencies });
  addVitestScripts(vfs, `${WEB_DIR}/package.json`);
  vfs.writeFile(`${WEB_DIR}/vitest.config.ts`, generateWebVitestConfig(kind));

  const sample = WEB_COMPONENT_TESTS[kind];
  const componentSource = vfs.readFile(sample.component);
  if (componentSource !== undefined) {
    vfs.writeFile(
      sample.test,
      kind === "svelte"
        ? generateSvelteHeaderTest(componentSource.includes("./UserMenu.svelte"))
        : kind === "nuxt"
          ? generateNuxtHeaderTest(componentSource.includes("./UserMenu.vue"))
          : WEB_COMPONENT_TEST_SOURCES[kind],
    );
    return;
  }

  const exampleTestPath =
    kind === "nuxt" ? `${WEB_DIR}/test/unit/example.test.ts` : `${WEB_DIR}/src/lib/example.test.ts`;
  vfs.writeFile(exampleTestPath, EXAMPLE_UNIT_TEST);
}

/**
 * Parts of a Vitest config that split its test files into two projects. A file that mocks a
 * module, fakes timers or changes a global keeps a process of its own; the others share one,
 * which saves setting up each file from nothing.
 */
function testProjects(testFiles: string) {
  return {
    imports: `import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
`,
    helpers: `const TEST_FILES = "${testFiles}";

// Test files share a process, so none pays for a clean start. A file that mocks modules, fakes
// timers or changes globals would leak into the next one and gets its own. It is found by its
// text: there is no list to keep.
const LEAKS = [
  /\\bvi\\.(?:mock|doMock|hoisted|spyOn|useFakeTimers|setSystemTime|stubGlobal|stubEnv)\\b/u,
  // A global or an environment variable that is written to.
  /\\b(?:globalThis|window|document|process\\.env)(?:\\.\\w+|\\[[^\\]]+\\])+\\s*=[^=]/u,
  /\\b(?:defineProperty|assign)\\((?:globalThis|window|process\\.env)\\b/u,
];
const PATTERN_CHARACTERS = /[()[\\]{}!*?]/gu;
const isolated = globSync(TEST_FILES, { cwd: import.meta.dirname })
  .filter((file) => {
    const source = readFileSync(join(import.meta.dirname, file), "utf8");
    return LEAKS.some((leak) => leak.test(source));
  })
  // Vitest reads these as patterns: forward slashes, and no special meaning for [id].
  .map((file) => file.replaceAll("\\\\", "/").replaceAll(PATTERN_CHARACTERS, "\\\\$&"));
// Two logical cores of an x64 processor share one real core. A worker on each makes tests slow
// enough to miss their time limits.
const maxWorkers = process.arch === "x64" ? "50%" : "100%";
`,
    /** The two projects, indented for a config's `test.projects`; `environment` for each. */
    entries: (environment?: string) => {
      const env = environment ? `, environment: "${environment}"` : "";
      const base = environment ? "" : "extends: true, ";
      return `      {
        ${base}test: {
          name: "shared"${env},
          include: [TEST_FILES],
          exclude: [...configDefaults.exclude, ...isolated],
          isolate: false,
        },
      },
      ...(isolated.length > 0
        ? [{ ${base}test: { name: "isolated"${env}, include: isolated } }]
        : []),`;
    },
  };
}

function generateWebVitestConfig(kind: WebTestKind): string {
  const tsx = testProjects("src/**/*.test.{ts,tsx}");
  const ts = testProjects("src/**/*.test.ts");
  const nuxtUnit = testProjects("test/unit/**/*.test.ts");
  switch (kind) {
    case "react":
      return `${tsx.imports}
import react from "@vitejs/plugin-react";
import { configDefaults, defineConfig } from "vitest/config";

${tsx.helpers}
// Standalone test config: the app's framework plugins (router codegen, SSR,
// deploy adapters) are not needed to unit test components.
export default defineConfig({
  plugins: [react()],
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    environment: "jsdom",
    maxWorkers,
    projects: [
${tsx.entries()}
    ],
${coverageBlock(["src/**/*.{ts,tsx}"])}
  },
});
`;
    case "solid":
      return `${tsx.imports}
import solid from "@solidjs/vite-plugin";
import { configDefaults, defineConfig } from "vitest/config";

${tsx.helpers}
// Standalone test config: Solid's compiler for JSX, without the app's router
// codegen and server plugins. Browser builds of Solid render into jsdom.
export default defineConfig({
  plugins: [solid()],
  resolve: {
    tsconfigPaths: true,
    conditions: ["browser", "development"],
  },
  test: {
    environment: "jsdom",
    maxWorkers,
    projects: [
${tsx.entries()}
    ],
${coverageBlock(["src/**/*.{ts,tsx}"])}
  },
});
`;
    case "svelte":
      return `${ts.imports}
import { sveltekit } from "@sveltejs/kit/vite";
import { svelteTesting } from "@testing-library/svelte/vite";
import { configDefaults, defineConfig } from "vitest/config";

${ts.helpers}
// svelteTesting() resolves Svelte's browser build and cleans up after each test.
export default defineConfig({
  plugins: [sveltekit(), svelteTesting()],
  test: {
    environment: "jsdom",
    maxWorkers,
    projects: [
${ts.entries()}
    ],
${coverageBlock(["src/**/*.{ts,svelte}"])}
  },
});
`;
    case "nuxt":
      return `${nuxtUnit.imports}
import { defineVitestProject } from "@nuxt/test-utils/config";
import { configDefaults, defineConfig } from "vitest/config";

${nuxtUnit.helpers}
// Plain unit tests run in Node; component tests under test/nuxt run inside a
// Nuxt runtime (auto-imports, plugins, Nuxt UI) through @nuxt/test-utils.
export default defineConfig({
  test: {
    maxWorkers,
    projects: [
${nuxtUnit.entries("node")}
      await defineVitestProject({
        test: {
          name: "nuxt",
          include: ["test/nuxt/**/*.test.ts"],
          environment: "nuxt",
        },
      }),
    ],
${coverageBlock(["app/**/*.{ts,vue}"])}
  },
});
`;
    case "astro":
      return `${ts.imports}
import { getViteConfig } from "astro/config";
import { configDefaults } from "vitest/config";

${ts.helpers}
// getViteConfig() applies the project's Astro config, so tests can render
// .astro components through the Container API.
export default getViteConfig({
  test: {
    environment: "node",
    maxWorkers,
    projects: [
${ts.entries()}
    ],
${coverageBlock(["src/**/*.ts"])}
  },
});
`;
  }
}

function setupServerVitest(vfs: VirtualFileSystem, config: ProjectConfig): void {
  addPackageDependency({
    vfs,
    packagePath: `${SERVER_DIR}/package.json`,
    devDependencies: ["vitest", "@vitest/coverage-v8", "@types/node"],
  });

  const indexContent = vfs.readFile(`${SERVER_DIR}/src/index.ts`) ?? "";
  const canTestApp = canTestHonoApp(config, indexContent);
  // Nitro keeps its sources under `server/` (routes, middleware) instead of `src/`.
  const sourceDir = config.backend === "nitro" ? "server" : "src";

  addVitestScripts(vfs, `${SERVER_DIR}/package.json`, !canTestApp);
  const tests = testProjects(`${sourceDir}/**/*.test.ts`);
  vfs.writeFile(
    `${SERVER_DIR}/vitest.config.ts`,
    `${tests.imports}
import { configDefaults, defineConfig } from "vitest/config";

${tests.helpers}
export default defineConfig({
  test: {
    environment: "node",
    maxWorkers,
    projects: [
${tests.entries()}
    ],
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
    devDependencies: ["vitest", "@vitest/coverage-v8", "@types/node"],
  });
  addVitestScripts(vfs, `${API_DIR}/package.json`);

  const ts = testProjects("src/**/*.test.ts");
  vfs.writeFile(
    `${API_DIR}/vitest.config.ts`,
    `${ts.imports}
import { configDefaults, defineConfig } from "vitest/config";

${ts.helpers}
export default defineConfig({
  test: {
    environment: "node",
    maxWorkers,
    projects: [
${ts.entries()}
    ],
${coverageBlock(["src/**/*.ts"])}
  },
});
`,
  );

  const routerSource = vfs.readFile(`${API_DIR}/src/routers/index.ts`) ?? "";
  const hasPrivateData =
    config.auth === "better-auth" && /privateData:\s*protectedProcedure/.test(routerSource);
  const hasContextType = /export (?:type|interface) Context\b/.test(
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
// database connection or session is needed. The context holds only what a test passes.
function createCaller(context: Partial<Context> = {}) {
  return appRouter.createCaller({ session: null, ...context } as Context);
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
// database connection or session is needed. The context holds only what a test passes.
function createClient(context: Partial<Context> = {}) {
  return createRouterClient(appRouter, {
    context: { session: null, ...context } as Context,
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

const SOLID_LOADER_TEST = `import { cleanup, render, screen } from "@solidjs/testing-library";
import { afterEach, describe, expect, it } from "vitest";

import Loader from "./loader";

afterEach(() => {
  cleanup();
});

describe("Loader", () => {
  it("announces loading to assistive technology", () => {
    render(() => <Loader />);

    const status = screen.getByRole("status");
    expect(status.textContent).toContain("Loading");
    expect(status.querySelector(".animate-spin")).not.toBeNull();
  });
});
`;

/**
 * The Svelte header test. With auth, the header's UserMenu reaches the auth
 * client and SvelteKit's `$app/env` modules, which only exist under the dev
 * server; the test stubs UserMenu out (a Svelte 5 component is a function).
 */
export function generateSvelteHeaderTest(hasUserMenu: boolean): string {
  const userMenuMock = hasUserMenu
    ? `
// UserMenu talks to the auth server through SvelteKit's env modules; render the
// header without it.
vi.mock("./UserMenu.svelte", () => ({ default: () => {} }));
`
    : "";
  return `import { render, screen } from "@testing-library/svelte";
import { describe, expect, it${hasUserMenu ? ", vi" : ""} } from "vitest";

import Header from "./Header.svelte";
${userMenuMock}
describe("Header", () => {
  it("links to the home page", () => {
    render(Header);

    expect(screen.getByRole("link", { name: "Home" }).getAttribute("href")).toBe("/");
  });
});
`;
}

/**
 * The Nuxt header test. With auth, the header's UserMenu reads the session from
 * the auth server; the test replaces it through @nuxt/test-utils' mockComponent.
 */
export function generateNuxtHeaderTest(hasUserMenu: boolean): string {
  const userMenuMock = hasUserMenu
    ? `
// UserMenu fetches the session from the auth server; render the header without it.
mockComponent("~/components/UserMenu.vue", () => () => null);
`
    : "";
  return `import { ${hasUserMenu ? "mockComponent, " : ""}mountSuspended } from "@nuxt/test-utils/runtime";
import { describe, expect, it } from "vitest";

import Header from "~/components/Header.vue";
${userMenuMock}
describe("Header", () => {
  it("links to the home page", async () => {
    const wrapper = await mountSuspended(Header);

    expect(wrapper.find('a[href="/"]').text()).toContain("Home");
  });
});
`;
}

const ASTRO_HEADER_TEST = `import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { describe, expect, it } from "vitest";

import Header from "./Header.astro";

describe("Header", () => {
  it("links to the home page", async () => {
    const container = await AstroContainer.create();
    const html = await container.renderToString(Header);

    expect(html).toMatch(/<a href="\\/"[^>]*>\\s*Home\\s*<\\/a>/);
  });
});
`;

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
// Root scripts
// ---------------------------------------------------------------------------

type RunAll = (script: string) => string;
type RunOne = (workspace: string, script: string) => string;

interface WorkspaceRunners {
  all: RunAll;
  one: RunOne;
}

export function getRunners(config: ProjectConfig): WorkspaceRunners {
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
  passThroughEnv?: string[];
};

/**
 * Inputs of the Turborepo tasks that read `.env` files: the workspace's own sources and every
 * `.env` of the project. Listed per task, because `globalDependencies` would empty the cache of
 * the type check too, which reads none of them.
 */
export const ENV_TASK_INPUTS = [
  "$TURBO_DEFAULT$",
  ".env*",
  "$TURBO_ROOT$/.env*",
  "$TURBO_ROOT$/apps/*/.env*",
  "$TURBO_ROOT$/packages/*/.env*",
];

const VITEST_TURBO_TASKS = {
  test: { inputs: ENV_TASK_INPUTS, outputs: [] },
  "test:coverage": { inputs: ENV_TASK_INPUTS, outputs: ["coverage/**"] },
  "test:watch": { cache: false, persistent: true },
} satisfies Record<string, TestingTask>;

const PLAYWRIGHT_TURBO_TASKS = {
  // Turborepo hides variables it does not know, and playwright.config.ts reads these.
  "test:e2e": { cache: false, passThroughEnv: ["CI", "E2E_*", "PLAYWRIGHT_*"] },
} satisfies Record<string, TestingTask>;

// Mutation runs are long and write their reports for the weekly pull request; never replay them.
const STRYKER_TASKS = {
  "test:mutation": { cache: false },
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
  "test:mutation"?: TestingTask;
}

export function getTestingTurboTasks(addons: readonly string[]): TestingTasks {
  const tasks: TestingTasks = {};
  if (addons.includes("vitest")) Object.assign(tasks, VITEST_TURBO_TASKS);
  if (addons.includes("playwright")) Object.assign(tasks, PLAYWRIGHT_TURBO_TASKS);
  if (addons.includes("stryker")) Object.assign(tasks, STRYKER_TASKS);
  return tasks;
}

export function getTestingNxTargets(addons: readonly string[]): TestingTasks {
  const targets: TestingTasks = {};
  if (addons.includes("vitest")) Object.assign(targets, VITEST_NX_TARGETS);
  if (addons.includes("playwright")) Object.assign(targets, PLAYWRIGHT_NX_TARGETS);
  if (addons.includes("stryker")) Object.assign(targets, STRYKER_TASKS);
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

export function appendGitignoreEntries(
  vfs: VirtualFileSystem,
  path: string,
  entries: string[],
): void {
  const content = vfs.readFile(path);
  if (content === undefined) return;
  const existing = new Set(content.split("\n").map((line) => line.trim()));
  const missing = entries.filter((entry) => entry.startsWith("#") || !existing.has(entry));
  if (missing.every((entry) => entry.startsWith("#"))) return;
  const base = content.endsWith("\n") ? content : `${content}\n`;
  vfs.writeFile(path, `${base}\n${missing.join("\n")}\n`);
}

const WEB_COMPONENT_TEST_SOURCES = {
  react: REACT_LOADER_TEST,
  solid: SOLID_LOADER_TEST,
  svelte: generateSvelteHeaderTest(false),
  nuxt: generateNuxtHeaderTest(false),
  astro: ASTRO_HEADER_TEST,
} satisfies Record<WebTestKind, string>;
