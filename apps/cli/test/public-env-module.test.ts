import { describe, expect, it } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { execa } from "execa";

import { createVirtual } from "../src/index";
import { collectFiles, SMOKE_DIR } from "./setup";

type CreateOptions = Parameters<typeof createVirtual>[0];

const base = {
  projectName: "public-env",
  packageManager: "bun",
  install: false,
  git: false,
  payments: "none",
  auth: "better-auth",
  api: "orpc",
  database: "sqlite",
  orm: "drizzle",
  dbSetup: "none",
  webDeploy: "none",
  serverDeploy: "none",
  frontend: ["tanstack-router"],
  backend: "hono",
  runtime: "bun",
  addons: ["turborepo"],
} satisfies Partial<CreateOptions>;

/** The stack factory generates: two Next.js apps and a Hono server, without varlock. */
const factoryStack = {
  ...base,
  frontend: ["next"],
  runtime: "node",
  database: "postgres",
  addons: ["turborepo", "boundaries", "auth-organization", "auth-admin"],
  extraApps: [{ kind: "frontend", name: "admin", frontend: "next" }],
} satisfies Partial<CreateOptions>;

async function generate(overrides: Partial<CreateOptions> = {}) {
  const result = await createVirtual({ ...base, ...overrides } as CreateOptions);
  if (result.isErr()) throw result.error;
  return collectFiles(result.value.root, result.value.root.path);
}

/** Modules that own an app's environment: the public env module, the server env and the env-check spec. */
const ENV_MODULE = /\/src\/env(\.(public|generated|runtime|server|schema))?\.ts$/;
/** Files the framework or a tool loads before the app runs; they read process.env themselves. */
const TOOL_CONFIG =
  /^apps\/[^/]+\/(next|vite|astro|nuxt|svelte|playwright|vitest|drizzle|app|metro|babel)\.config\.[cm]?[jt]s$/;
/** Flags the bundler or framework sets, not variables the project declares. */
const FRAMEWORK_FLAGS = new Set(["NEXT_RUNTIME", "DEV", "PROD", "SSR", "MODE", "BASE_URL"]);

function clientApps(files: Map<string, string>) {
  const apps = new Set<string>();
  for (const path of files.keys()) {
    const match = /^(apps\/[^/]+)\/package\.json$/.exec(path);
    if (match && match[1] !== "apps/server") apps.add(match[1]!);
  }
  return [...apps];
}

function envModule(files: Map<string, string>, app: string) {
  for (const name of ["env.public.ts", "env.generated.ts", "env.ts"]) {
    const content = files.get(`${app}/src/${name}`);
    if (content !== undefined) return { path: `${app}/src/${name}`, content };
  }
  throw new Error(`Missing env module in ${app}`);
}

/** Every process.env / import.meta.env read in a client app outside its env module. */
function directEnvReads(files: Map<string, string>) {
  const apps = clientApps(files);
  const reads: string[] = [];
  for (const [path, content] of files) {
    if (!apps.some((app) => path.startsWith(`${app}/`))) continue;
    if (!/\.(ts|tsx|js|mjs|vue|svelte|astro)$/.test(path)) continue;
    if (ENV_MODULE.test(path) || TOOL_CONFIG.test(path)) continue;
    for (const match of content.matchAll(
      /(process\.env|import\.meta\.env)(?:\.([A-Z_][A-Z0-9_]*))?/g,
    )) {
      if (match[2] && FRAMEWORK_FLAGS.has(match[2])) continue;
      reads.push(`${path}: ${match[0]}`);
    }
  }
  return reads;
}

const CLIENT_VARIANTS: Array<[string, Partial<CreateOptions>]> = [
  ["factory stack (next + admin next + hono)", factoryStack],
  ["tanstack-router", { frontend: ["tanstack-router"] }],
  ["react-router", { frontend: ["react-router"] }],
  ["tanstack-start", { frontend: ["tanstack-start"] }],
  ["solid", { frontend: ["solid"] }],
  ["svelte", { frontend: ["svelte"] }],
  ["nuxt", { frontend: ["nuxt"] }],
  ["astro", { frontend: ["astro"] }],
  ["native", { frontend: ["native-uniwind"] }],
  [
    "next on cloudflare",
    {
      frontend: ["next"],
      runtime: "workers",
      webDeploy: "cloudflare",
      serverDeploy: "cloudflare",
      dbSetup: "d1",
    },
  ],
  ["next fullstack", { frontend: ["next"], backend: "self", runtime: "none" }],
  [
    "convex",
    {
      frontend: ["tanstack-router", "native-bare"],
      backend: "convex",
      runtime: "none",
      database: "none",
      orm: "none",
      api: "none",
    },
  ],
];

describe("[B6] public env module without varlock", () => {
  for (const [name, overrides] of CLIENT_VARIANTS) {
    it(`validates every client app's variables: ${name}`, async () => {
      const files = await generate(overrides);
      const apps = clientApps(files);
      expect(apps.length).toBeGreaterThan(0);
      for (const app of apps) {
        const { path, content } = envModule(files, app);
        expect(content, path).toContain("safeParse(");
        expect(content, path).not.toMatch(/ as string\b/);
        const pkg = JSON.parse(files.get(`${app}/package.json`)!) as {
          dependencies?: Record<string, string>;
        };
        expect(pkg.dependencies?.zod, `${app} depends on zod`).toBeDefined();
      }
    });
  }

  it("lists each Next.js public variable literally so the bundler inlines it", async () => {
    const files = await generate(factoryStack);
    for (const app of ["apps/web", "apps/admin"]) {
      const content = files.get(`${app}/src/env.ts`)!;
      expect(content).toContain("process.env.NEXT_PUBLIC_SERVER_URL");
      expect(content).toContain("process.env.NODE_ENV");
      expect(content).not.toMatch(/process\.env\[/);
    }
  });

  const READ_VARIANTS: Array<[string, Partial<CreateOptions>]> = [
    ...CLIENT_VARIANTS,
    [
      "next with sentry, posthog and recaptcha",
      {
        frontend: ["next"],
        addons: ["turborepo", "sentry", "posthog", "recaptcha", "auth-emails"],
      },
    ],
    ["next with commet", { frontend: ["next"], payments: "commet" }],
    ["next with trpc", { frontend: ["next"], api: "trpc" }],
    [
      "next with turnstile",
      {
        frontend: ["next"],
        addons: ["turborepo", "turnstile"],
        runtime: "workers",
        webDeploy: "cloudflare",
        serverDeploy: "cloudflare",
        dbSetup: "d1",
      },
    ],
    [
      "tanstack-router with sentry, posthog, onesignal and recaptcha",
      {
        frontend: ["tanstack-router"],
        addons: ["turborepo", "sentry", "posthog", "onesignal", "recaptcha", "auth-emails"],
      },
    ],
    [
      "react-router with sentry and posthog",
      { frontend: ["react-router"], addons: ["turborepo", "sentry", "posthog"] },
    ],
    [
      "tanstack-start with sentry, posthog and turnstile",
      {
        frontend: ["tanstack-start"],
        addons: ["turborepo", "sentry", "posthog", "turnstile"],
        runtime: "workers",
        webDeploy: "cloudflare",
        serverDeploy: "cloudflare",
        dbSetup: "d1",
      },
    ],
    [
      "solid with sentry, posthog and onesignal",
      { frontend: ["solid"], addons: ["turborepo", "sentry", "posthog", "onesignal"] },
    ],
    [
      "astro with sentry, posthog and onesignal",
      { frontend: ["astro"], addons: ["turborepo", "sentry", "posthog", "onesignal"] },
    ],
    ["native with onesignal", { frontend: ["native-uniwind"], addons: ["turborepo", "onesignal"] }],
  ];

  for (const [name, overrides] of READ_VARIANTS) {
    it(`reads env only through the env module: ${name}`, async () => {
      const files = await generate(overrides);
      expect(directEnvReads(files)).toEqual([]);
    });
  }

  it("fails fast with a readable error on a missing or invalid variable", async () => {
    const files = await generate(factoryStack);
    const dir = join(SMOKE_DIR, "public-env-next");
    const path = join(dir, "env.ts");
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, files.get("apps/web/src/env.ts")!);
    await writeFile(
      join(dir, "print.ts"),
      'import { ENV } from "./env";\nconsole.log(JSON.stringify(ENV));\n',
    );
    const run = (env: Record<string, string>) =>
      execa("bun", ["print.ts"], {
        cwd: dir,
        reject: false,
        extendEnv: false,
        env: { PATH: process.env.PATH ?? "", ...env },
      });

    const ok = await run({ NEXT_PUBLIC_SERVER_URL: "http://localhost:3000", NODE_ENV: "test" });
    expect(ok.exitCode).toBe(0);
    expect(JSON.parse(ok.stdout)).toEqual({
      NODE_ENV: "test",
      NEXT_PUBLIC_SERVER_URL: "http://localhost:3000",
    });

    const missing = await run({ NODE_ENV: "test" });
    expect(missing.exitCode).not.toBe(0);
    expect(missing.stderr).toContain("NEXT_PUBLIC_SERVER_URL");

    const invalid = await run({ NEXT_PUBLIC_SERVER_URL: "not a url", NODE_ENV: "test" });
    expect(invalid.exitCode).not.toBe(0);
    expect(invalid.stderr).toContain("NEXT_PUBLIC_SERVER_URL");
  });

  it("leaves the varlock path to varlock", async () => {
    const files = await generate({ ...factoryStack, addons: [...factoryStack.addons, "varlock"] });
    expect(files.get("apps/web/src/env.ts")).toBeUndefined();
    expect(files.get("apps/web/src/lib/auth-client.ts")).toContain(
      "process.env.NEXT_PUBLIC_SERVER_URL",
    );
    expect(files.get("apps/web/src/utils/orpc.ts")).toContain("process.env.NEXT_PUBLIC_SERVER_URL");
  });
});
