import { describe, expect, it } from "bun:test";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { execa } from "execa";

import { createVirtual } from "../src/index";
import { collectFiles, SMOKE_DIR } from "./setup";

type CreateOptions = Parameters<typeof createVirtual>[0];
type PackageJson = {
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

const baseConfig = {
  projectName: "testing-addons",
  packageManager: "bun",
  install: false,
  git: false,
  payments: "none",
  auth: "better-auth",
  backend: "hono",
  runtime: "bun",
  api: "trpc",
  database: "sqlite",
  orm: "drizzle",
  dbSetup: "none",
  webDeploy: "none",
  serverDeploy: "none",
  frontend: ["tanstack-router"],
  addons: ["vitest"],
} satisfies Partial<CreateOptions>;

async function generate(overrides: Partial<CreateOptions>) {
  const result = await createVirtual({ ...baseConfig, ...overrides } as CreateOptions);
  if (result.isErr()) throw result.error;
  return collectFiles(result.value.root, result.value.root.path);
}

function readJson<T = PackageJson>(files: Map<string, string>, path: string): T {
  const content = files.get(path);
  if (content === undefined) throw new Error(`missing ${path}`);
  return JSON.parse(content) as T;
}

function devDeps(files: Map<string, string>, path: string): string[] {
  return Object.keys(readJson(files, path).devDependencies ?? {});
}

describe("vitest addon", () => {
  it("adds tests, coverage scripts and configs to web, server and API workspaces", async () => {
    const files = await generate({ addons: ["turborepo", "vitest"] });

    for (const workspace of ["apps/web", "apps/server", "packages/api"]) {
      expect(files.has(`${workspace}/vitest.config.ts`)).toBe(true);
      const pkg = readJson(files, `${workspace}/package.json`);
      expect(pkg.scripts?.test).toBe("vitest run");
      expect(pkg.scripts?.["test:coverage"]).toBe("vitest run --coverage");
      expect(devDeps(files, `${workspace}/package.json`)).toEqual(
        expect.arrayContaining(["vitest", "@vitest/coverage-v8"]),
      );
    }

    expect(files.has("apps/web/src/components/loader.test.tsx")).toBe(true);
    expect(files.has("apps/server/src/index.test.ts")).toBe(true);
    expect(files.has("packages/api/src/routers/index.test.ts")).toBe(true);

    const root = readJson(files, "package.json");
    expect(root.scripts?.test).toBe("turbo run test");
    expect(root.scripts?.["test:coverage"]).toBe("turbo run test:coverage");

    const turbo = readJson<{ tasks: Record<string, { outputs?: string[] }> }>(files, "turbo.json");
    expect(turbo.tasks.test).toBeDefined();
    expect(turbo.tasks["test:coverage"]?.outputs).toEqual(["coverage/**"]);
  });

  it("uses plain Vite + Vitest, never Vite+", async () => {
    const files = await generate({});
    for (const [path, content] of files) {
      if (!path.includes("vitest.config") && !path.endsWith(".test.ts") && !path.endsWith(".tsx"))
        continue;
      expect(content).not.toContain("vite-plus");
    }
    expect(files.get("apps/web/vitest.config.ts")).toContain('from "vitest/config"');
  });

  it("rejects combining vitest with vite-plus", async () => {
    const result = await createVirtual({
      ...baseConfig,
      addons: ["vite-plus", "vitest"],
    } as CreateOptions);
    expect(result.isErr()).toBe(true);
  });

  it("does nothing when the addon is not selected", async () => {
    const files = await generate({ addons: ["turborepo"] });
    expect([...files.keys()].some((path) => path.endsWith("vitest.config.ts"))).toBe(false);
    expect(readJson(files, "package.json").scripts?.test).toBeUndefined();
    expect(
      readJson<{ tasks: { test?: { outputs?: string[] } } }>(files, "turbo.json").tasks.test,
    ).toBe(undefined);
  });

  const webCases = [
    {
      frontend: "next",
      api: "trpc",
      test: "apps/web/src/components/loader.test.tsx",
      environment: "jsdom",
      deps: ["@testing-library/react", "@testing-library/dom", "jsdom", "@vitejs/plugin-react"],
    },
    {
      frontend: "react-router",
      api: "trpc",
      test: "apps/web/src/components/loader.test.tsx",
      environment: "jsdom",
      deps: ["@testing-library/react", "@testing-library/dom", "jsdom", "@vitejs/plugin-react"],
    },
    {
      frontend: "tanstack-start",
      api: "trpc",
      test: "apps/web/src/components/loader.test.tsx",
      environment: "jsdom",
      deps: ["@testing-library/react", "@testing-library/dom", "jsdom", "@vitejs/plugin-react"],
    },
    {
      frontend: "solid",
      api: "orpc",
      test: "apps/web/src/components/loader.test.tsx",
      environment: "jsdom",
      deps: ["@solidjs/testing-library", "@testing-library/dom", "jsdom"],
    },
    {
      frontend: "svelte",
      api: "orpc",
      test: "apps/web/src/components/Header.test.ts",
      environment: "jsdom",
      deps: ["@testing-library/svelte", "@testing-library/dom", "jsdom"],
    },
    {
      frontend: "nuxt",
      api: "orpc",
      test: "apps/web/test/nuxt/header.test.ts",
      environment: "nuxt",
      deps: ["@nuxt/test-utils", "@vue/test-utils", "happy-dom"],
    },
    {
      frontend: "astro",
      api: "orpc",
      test: "apps/web/src/components/Header.test.ts",
      environment: "node",
      deps: [],
    },
  ] as const;

  for (const { frontend, api, test, environment, deps } of webCases) {
    it(`generates a component test for ${frontend}`, async () => {
      const files = await generate({ frontend: [frontend], api });
      expect(files.has(test)).toBe(true);

      const config = files.get("apps/web/vitest.config.ts") ?? "";
      expect(config).toContain(`environment: "${environment}"`);

      const webDevDeps = devDeps(files, "apps/web/package.json");
      expect(webDevDeps).toEqual(expect.arrayContaining([...deps]));
      if (frontend === "astro") {
        expect(config).toContain("getViteConfig");
        expect(files.get(test)).toContain("AstroContainer");
      }
    });
  }

  it("stubs the auth user menu in Svelte and Nuxt header tests only when auth renders it", async () => {
    for (const auth of ["better-auth", "none"] as const) {
      const svelte = await generate({ frontend: ["svelte"], api: "orpc", auth });
      const svelteTest = svelte.get("apps/web/src/components/Header.test.ts") ?? "";
      expect(svelteTest.includes('vi.mock("./UserMenu.svelte"')).toBe(auth === "better-auth");

      const nuxt = await generate({ frontend: ["nuxt"], api: "orpc", auth });
      const nuxtTest = nuxt.get("apps/web/test/nuxt/header.test.ts") ?? "";
      expect(nuxtTest.includes('mockComponent("~/components/UserMenu.vue"')).toBe(
        auth === "better-auth",
      );
    }
  });

  it("skips the in-process app test for servers that listen on import", async () => {
    const files = await generate({ backend: "express", runtime: "node", api: "orpc" });
    expect(files.has("apps/server/src/index.test.ts")).toBe(false);
    expect(readJson(files, "apps/server/package.json").scripts?.test).toBe(
      "vitest run --passWithNoTests",
    );
  });

  it("tests oRPC routers through a router client and keeps tests out of the declaration build", async () => {
    const files = await generate({ frontend: ["svelte"], api: "orpc" });
    const routerTest = files.get("packages/api/src/routers/index.test.ts") ?? "";
    expect(routerTest).toContain("createRouterClient");
    expect(routerTest).toContain("UNAUTHORIZED");

    const tsconfig = readJson<{ exclude?: string[] }>(files, "packages/api/tsconfig.json");
    expect(tsconfig.exclude).toContain("src/**/*.test.ts");
  });

  it("only asserts the protected route when auth is configured", async () => {
    const files = await generate({ auth: "none" });
    const routerTest = files.get("packages/api/src/routers/index.test.ts") ?? "";
    expect(routerTest).toContain("healthCheck");
    expect(routerTest).not.toContain("privateData");
  });

  it("runs workspace tests through the package manager without a task runner", async () => {
    const files = await generate({ packageManager: "pnpm" });
    expect(readJson(files, "package.json").scripts?.test).toBe("pnpm -r --if-present test");
  });

  it("registers nx target defaults", async () => {
    const files = await generate({ addons: ["nx", "vitest"] });
    const nx = readJson<{ targetDefaults: Record<string, { outputs?: string[] }> }>(
      files,
      "nx.json",
    );
    expect(nx.targetDefaults.test).toBeDefined();
    expect(nx.targetDefaults["test:coverage"]?.outputs).toEqual(["{projectRoot}/coverage"]);
    expect(readJson(files, "package.json").scripts?.test).toBe("nx run-many -t test");
  });
});

/** Test projects the API package's generated Vitest config makes for these test files. */
async function vitestProjects(name: string, tests: Record<string, string>) {
  const files = await generate({});
  const dir = join(SMOKE_DIR, name);
  await rm(dir, { recursive: true, force: true });
  const write = async (path: string, content: string) => {
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path), content);
  };
  await write("vitest.config.ts", files.get("packages/api/vitest.config.ts") ?? "");
  await write(
    "node_modules/vitest/package.json",
    JSON.stringify({ name: "vitest", type: "module", exports: { "./config": "./config.js" } }),
  );
  await write(
    "node_modules/vitest/config.js",
    "export const defineConfig = (config) => config;\nexport const configDefaults = { exclude: [] };\n",
  );
  for (const [path, content] of Object.entries(tests)) await write(path, content);
  await write(
    "print.ts",
    'import config from "./vitest.config.ts";\nconsole.log(JSON.stringify(config.test.projects.map(({ test }) => test)));\n',
  );
  const { stdout } = await execa("bun", ["print.ts"], { cwd: dir });
  return JSON.parse(stdout) as {
    name: string;
    include: string[];
    exclude?: string[];
    isolate?: boolean;
  }[];
}

describe("vitest projects", () => {
  it("shares a process between plain tests and isolates the ones that would leak", async () => {
    const projects = await vitestProjects("vitest-projects", {
      "src/plain.test.ts": "expect(add(1, 2)).toBe(3); // window.name === undefined",
      "src/mocked.test.ts": 'vi.mock("./db");',
      "src/nested/[id].test.ts": "vi.useFakeTimers();",
      "src/global.test.ts": "globalThis.fetch = fake;",
      "src/environment.test.ts": 'process.env.API_KEY = "x";',
    });
    const [shared, isolated] = projects;
    expect(shared).toMatchObject({ name: "shared", isolate: false });
    expect(isolated?.isolate).toBeUndefined();
    expect([...(isolated?.include ?? [])].sort()).toEqual([
      "src/environment.test.ts",
      "src/global.test.ts",
      "src/mocked.test.ts",
      String.raw`src/nested/\[id\].test.ts`,
    ]);
    expect(shared?.exclude).toEqual(isolated?.include);
  });

  it("makes no empty project when nothing needs isolation", async () => {
    const projects = await vitestProjects("vitest-projects-plain", {
      "src/plain.test.ts": "expect(1).toBe(1);",
    });
    expect(projects.map(({ name }) => name)).toEqual(["shared"]);
  });
});

describe("playwright addon", () => {
  it("gives each test a user of its own where tests can sign one up", async () => {
    const addons: CreateOptions["addons"] = ["playwright"];
    const plain = await generate({ addons });
    expect(plain.has("apps/web/e2e/dashboard.spec.ts")).toBe(true);
    const fixtures = plain.get("apps/web/e2e/fixtures.ts") ?? "";
    expect(fixtures).not.toContain("organization");
    expect(fixtures).not.toContain("verify-email");

    const teams = await generate({ addons: [...addons, "auth-organization", "auth-emails"] });
    expect(teams.get("apps/web/e2e/fixtures.ts")).toContain("/organization/create");
    expect(teams.get("apps/web/e2e/fixtures.ts")).toContain("verify-email");
  });

  for (const [reason, overrides] of [
    ["there are no accounts", { auth: "none" }],
    ["a captcha guards sign-up", { addons: ["playwright", "recaptcha"] }],
    ["the payment provider answers sign-ups", { payments: "polar" }],
  ] as const) {
    it(`writes no user fixtures when ${reason}`, async () => {
      const files = await generate({ addons: ["playwright"], ...overrides } as CreateOptions);
      expect(files.has("apps/web/playwright.config.ts")).toBe(true);
      expect(files.has("apps/web/e2e/fixtures.ts")).toBe(false);
    });
  }

  it("adds an e2e suite to the Next.js app", async () => {
    const files = await generate({ frontend: ["next"], addons: ["turborepo", "playwright"] });

    expect(files.has("apps/web/e2e/home.spec.ts")).toBe(true);
    const config = files.get("apps/web/playwright.config.ts") ?? "";
    expect(config).toContain('"http://localhost:3001"');
    // The framework's dev command, pinned to the port E2E_PORT_OFFSET moves.
    expect(config).toContain("`bun x next dev --port ${port}`");

    const web = readJson(files, "apps/web/package.json");
    expect(web.scripts?.["test:e2e"]).toBe("playwright test");
    expect(devDeps(files, "apps/web/package.json")).toContain("@playwright/test");

    expect(readJson(files, "package.json").scripts?.["test:e2e"]).toBe("turbo run test:e2e -F web");
    const turbo = readJson<{ tasks: Record<string, { cache?: boolean }> }>(files, "turbo.json");
    expect(turbo.tasks["test:e2e"]?.cache).toBe(false);
    const gitignore = files.get(".gitignore") ?? "";
    expect(gitignore).toContain("playwright-report");
    // The suite runs inside apps/web, so cache and saved sign-in paths must match below the root.
    for (const entry of ["**/playwright/.cache/", "**/playwright/.auth/", "**/e2e/.auth/"]) {
      expect(gitignore.split("\n")).toContain(entry);
    }
  });

  for (const [frontend, port] of [
    ["svelte", 5173],
    ["react-router", 5173],
    ["astro", 4321],
    ["nuxt", 3001],
  ] as const) {
    it(`targets the ${frontend} dev port`, async () => {
      const files = await generate({
        frontend: [frontend],
        api: frontend === "react-router" ? "trpc" : "orpc",
        addons: ["playwright"],
      });
      expect(files.get("apps/web/playwright.config.ts")).toContain(`"http://localhost:${port}"`);
    });
  }

  it("uses the portless origin when portless mode is on", async () => {
    const files = await generate({
      frontend: ["next"],
      addons: ["playwright"],
      portless: true,
    });
    const config = files.get("apps/web/playwright.config.ts") ?? "";
    expect(config).toContain('"https://testing-addons.localhost"');
    expect(config).toContain("ignoreHTTPSErrors: true");
  });

  it("requires a web frontend", async () => {
    const result = await createVirtual({
      ...baseConfig,
      frontend: ["native-bare"],
      addons: ["playwright"],
    } as CreateOptions);
    expect(result.isErr()).toBe(true);
  });
});
