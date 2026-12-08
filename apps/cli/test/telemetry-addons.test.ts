import { describe, expect, it } from "bun:test";
import { join } from "node:path";

import { getSentryServerSetup, validateAddonCompatibility } from "@better-t-stack/types";
import fs from "fs-extra";

import { createVirtual } from "../src/index";
import { collectFiles } from "./setup";
import { expectError, expectSuccess, runCreateTest } from "./test-utils";

type CreateOptions = Parameters<typeof createVirtual>[0];
type Frontend = NonNullable<CreateOptions["frontend"]>[number];

const baseConfig = {
  projectName: "telemetry-test",
  packageManager: "bun",
  install: false,
  git: false,
  payments: "none",
  examples: ["none"],
  auth: "none",
  api: "none",
  database: "none",
  orm: "none",
  dbSetup: "none",
  webDeploy: "none",
  serverDeploy: "none",
  backend: "self",
  runtime: "none",
} satisfies Partial<CreateOptions>;

async function generate(overrides: Partial<CreateOptions>) {
  const result = await createVirtual({ ...baseConfig, ...overrides } as CreateOptions);
  if (result.isErr()) throw result.error;
  return collectFiles(result.value.root, result.value.root.path);
}

function json(files: Map<string, string>, path: string) {
  const content = files.get(path);
  if (content === undefined) throw new Error(`Missing ${path}`);
  return JSON.parse(content) as {
    dependencies?: Record<string, string>;
    scripts?: Record<string, string>;
  };
}

/** Each frontend's Sentry SDK and the generated file that initializes it in the browser. */
const SENTRY_FRONTENDS = [
  { frontend: "next", sdk: "@sentry/nextjs", entry: "apps/web/src/instrumentation-client.ts" },
  {
    frontend: "tanstack-start",
    sdk: "@sentry/tanstackstart-react",
    entry: "apps/web/src/instrument.client.ts",
  },
  { frontend: "tanstack-router", sdk: "@sentry/react", entry: "apps/web/src/main.tsx" },
  { frontend: "react-router", sdk: "@sentry/react-router", entry: "apps/web/src/entry.client.tsx" },
  { frontend: "nuxt", sdk: "@sentry/nuxt", entry: "apps/web/sentry.client.config.ts" },
  { frontend: "svelte", sdk: "@sentry/sveltekit", entry: "apps/web/src/hooks.client.ts" },
  { frontend: "solid", sdk: "@sentry/solid", entry: "apps/web/src/lib/telemetry.ts" },
  { frontend: "astro", sdk: "@sentry/astro", entry: "apps/web/sentry.client.config.ts" },
] as const satisfies ReadonlyArray<{ frontend: Frontend; sdk: string; entry: string }>;

/** Each frontend's PostHog packages and the generated file that initializes it. */
const POSTHOG_FRONTENDS = [
  {
    frontend: "next",
    packages: ["posthog-js", "@posthog/react"],
    entry: "apps/web/src/instrumentation-client.ts",
  },
  {
    frontend: "tanstack-start",
    packages: ["posthog-js", "@posthog/react"],
    entry: "apps/web/src/lib/posthog.ts",
  },
  {
    frontend: "tanstack-router",
    packages: ["posthog-js", "@posthog/react"],
    entry: "apps/web/src/lib/posthog.ts",
  },
  {
    frontend: "react-router",
    packages: ["posthog-js", "@posthog/react"],
    entry: "apps/web/src/lib/posthog.ts",
  },
  { frontend: "nuxt", packages: ["@posthog/nuxt"], entry: "apps/web/nuxt.config.ts" },
  { frontend: "svelte", packages: ["posthog-js"], entry: "apps/web/src/hooks.client.ts" },
  { frontend: "solid", packages: ["posthog-js"], entry: "apps/web/src/lib/telemetry.ts" },
  {
    frontend: "astro",
    packages: ["posthog-js"],
    entry: "apps/web/src/components/PostHog.astro",
  },
] as const satisfies ReadonlyArray<{ frontend: Frontend; packages: string[]; entry: string }>;

const PUBLIC_PREFIX = {
  next: "NEXT_PUBLIC_",
  nuxt: "NUXT_PUBLIC_",
  svelte: "PUBLIC_",
  astro: "PUBLIC_",
  "tanstack-start": "VITE_",
  "tanstack-router": "VITE_",
  "react-router": "VITE_",
  solid: "VITE_",
} as const;

function selfOrServer(frontend: Frontend): Partial<CreateOptions> {
  // TanStack Router and React Router SPA-style templates have no fullstack mode.
  return frontend === "tanstack-router" || frontend === "react-router"
    ? { backend: "hono", runtime: "bun" }
    : { backend: "self", runtime: "none" };
}

describe("Sentry addon generation", () => {
  for (const { frontend, sdk, entry } of SENTRY_FRONTENDS) {
    it(`initializes ${sdk} for ${frontend}`, async () => {
      const files = await generate({
        projectName: `sentry-${frontend}`,
        frontend: [frontend],
        addons: ["sentry"],
        ...selfOrServer(frontend),
      });

      expect(json(files, "apps/web/package.json").dependencies?.[sdk]).toBeDefined();
      expect(files.get(entry)).toContain(sdk);
      expect(files.get(entry)).toContain("SENTRY_DSN");
      expect(files.get("apps/web/.env")).toContain(`${PUBLIC_PREFIX[frontend]}SENTRY_DSN=`);
      expect(files.get("README.md")).toContain("### Sentry");
    });
  }

  it("wires Next.js server instrumentation and the build plugin", async () => {
    const files = await generate({ frontend: ["next"], addons: ["sentry"] });

    expect(files.get("apps/web/src/instrumentation.ts")).toContain("onRequestError");
    expect(files.has("apps/web/src/sentry.server.config.ts")).toBe(true);
    expect(files.has("apps/web/src/sentry.edge.config.ts")).toBe(true);
    expect(files.has("apps/web/src/app/global-error.tsx")).toBe(true);
    expect(files.get("apps/web/next.config.ts")).toContain("withSentryConfig(");
  });

  it("runs Sentry before a SvelteKit handle that auth already owns", async () => {
    const files = await generate({
      frontend: ["svelte"],
      addons: ["sentry"],
      auth: "better-auth",
      api: "orpc",
      database: "sqlite",
      orm: "drizzle",
    });

    const hooks = files.get("apps/web/src/hooks.server.ts") ?? "";
    expect(hooks).toContain("svelteKitHandler");
    expect(hooks).toContain("sequence(Sentry.sentryHandle(), appHandle)");
    expect(hooks).toContain("Sentry.handleErrorWithSentry()");
    expect(hooks.match(/export const handle\b/g)).toHaveLength(1);
    expect(files.get("apps/web/vite.config.ts")).toContain("sentrySvelteKit(");
  });

  it("initializes the SvelteKit server SDK where the adapter allows it", async () => {
    // adapter-auto rejects instrumentation.server.ts, so the SDK starts in hooks.server.ts.
    const auto = await generate({ frontend: ["svelte"], addons: ["sentry"] });
    expect(auto.has("apps/web/src/instrumentation.server.ts")).toBe(false);
    expect(auto.get("apps/web/src/hooks.server.ts")).toContain("Sentry.init(");
    expect(auto.get("apps/web/vite.config.ts")).not.toContain("tracing:");

    // adapter-node loads it before the server, which SvelteKit's tracing needs.
    const node = await generate({ frontend: ["svelte"], addons: ["sentry"], webDeploy: "docker" });
    expect(node.get("apps/web/src/instrumentation.server.ts")).toContain("Sentry.init(");
    expect(node.get("apps/web/src/hooks.server.ts")).not.toContain("Sentry.init(");
    expect(node.get("apps/web/vite.config.ts")).toContain("tracing: { server: true }");
  });

  it("preloads the instrument file for Express on Node.js", async () => {
    const files = await generate({
      frontend: ["tanstack-router"],
      backend: "express",
      runtime: "node",
      addons: ["sentry"],
    });

    const server = json(files, "apps/server/package.json");
    expect(server.dependencies?.["@sentry/node"]).toBeDefined();
    expect(server.scripts?.dev).toContain("--import ./src/instrument.ts");
    expect(server.scripts?.start).toContain("--import ./dist/instrument.mjs");
    expect(files.get("apps/server/tsdown.config.ts")).toContain("./src/instrument.ts");
    expect(files.get("apps/server/src/instrument.ts")).toContain("@sentry/node");
    expect(files.get("apps/server/.env")).toContain("SENTRY_DSN=");
    // An empty DSN must not make the server env loader throw.
    expect(files.get("apps/server/src/env.runtime.ts")).toContain("process.env.SENTRY_DSN");
  });

  it("uses the Hono middleware inline on Bun", async () => {
    const files = await generate({
      frontend: ["tanstack-router"],
      backend: "hono",
      runtime: "bun",
      addons: ["sentry"],
    });

    expect(files.get("apps/server/src/index.ts")).toContain('from "@sentry/hono/bun"');
    expect(files.has("apps/server/src/instrument.ts")).toBe(false);
    expect(json(files, "apps/server/package.json").scripts?.start).not.toContain("--preload");
  });

  it("wraps Elysia with withElysia", async () => {
    const files = await generate({
      frontend: ["tanstack-router"],
      backend: "elysia",
      runtime: "bun",
      addons: ["sentry"],
    });

    const index = files.get("apps/server/src/index.ts") ?? "";
    expect(index).toContain("Sentry.withElysia(");
    expect(index.indexOf('import "./instrument"')).toBeLessThan(index.indexOf('from "elysia"'));
    expect(json(files, "apps/server/package.json").dependencies?.["@sentry/elysia"]).toBeDefined();
  });

  it("keeps the Elysia app wrapped when i18n binds it", async () => {
    const files = await generate({
      frontend: ["tanstack-router"],
      backend: "elysia",
      runtime: "bun",
      api: "orpc",
      addons: ["sentry"],
      i18n: "paraglide",
      i18nOptions: { sourceLocale: "en", locales: ["en", "fr"], translateSkill: false },
    });

    const index = files.get("apps/server/src/index.ts") ?? "";
    expect(index).toContain("const app = Sentry.withElysia(new Elysia())");
    expect(index).toContain("withLocale(app);");
  });

  it("keeps evlog's setup outside the Elysia wrapper", async () => {
    const result = await runCreateTest({
      projectName: "sentry-evlog-elysia",
      frontend: ["tanstack-router"],
      backend: "elysia",
      runtime: "bun",
      api: "orpc",
      auth: "better-auth",
      database: "sqlite",
      orm: "drizzle",
      addons: ["sentry", "evlog"],
    });
    expectSuccess(result);

    const index = await fs.readFile(join(result.projectDir, "apps/server/src/index.ts"), "utf8");
    const wrapper = index.indexOf("Sentry.withElysia(");
    expect(wrapper).toBeGreaterThan(index.indexOf("initLogger("));
    expect(wrapper).toBeGreaterThan(index.indexOf("createAuthMiddleware("));
    expect(index.indexOf(".use(evlog(")).toBeGreaterThan(wrapper);
  });

  it("leaves serverless API deployments uninstrumented", () => {
    expect(
      getSentryServerSetup({
        addons: ["sentry"],
        backend: "hono",
        runtime: "node",
        serverDeploy: "vercel",
      }),
    ).toBe("none");
    expect(getSentryServerSetup({ addons: ["sentry"], backend: "nitro", runtime: "workers" })).toBe(
      "none",
    );
  });
});

describe("Sentry on Cloudflare", () => {
  const cloudflare = {
    webDeploy: "cloudflare",
    addons: ["sentry"],
  } satisfies Partial<CreateOptions>;
  const infra = "packages/infra/alchemy.run.ts";

  it("instruments Hono on Workers with the Cloudflare middleware", async () => {
    const files = await generate({
      ...cloudflare,
      frontend: ["tanstack-router"],
      backend: "hono",
      runtime: "workers",
      serverDeploy: "cloudflare",
    });

    expect(files.get("apps/server/src/index.ts")).toContain('from "@sentry/hono/cloudflare"');
    expect(files.get("apps/server/src/index.ts")).toContain("dsn: ENV.SENTRY_DSN");
    expect(files.has("apps/server/src/instrument.ts")).toBe(false);
    const server = json(files, "apps/server/package.json");
    expect(server.dependencies?.["@sentry/cloudflare"]).toBeDefined();
    expect(server.dependencies?.["@sentry/node"]).toBeUndefined();
    expect(files.get(infra)).toContain(
      'SENTRY_DSN: Config.String("SENTRY_DSN").pipe(Config.withDefault("")),',
    );
  });

  it("wraps the OpenNext Worker for Next.js", async () => {
    const files = await generate({ ...cloudflare, frontend: ["next"] });

    expect(files.get("apps/web/worker.ts")).toContain('from "@sentry/nextjs/cloudflare"');
    expect(files.get("apps/web/wrangler.jsonc")).toContain('"main": "worker.ts"');
    // worker.ts imports the OpenNext build output, so it stays out of the type check.
    expect(files.get("apps/web/tsconfig.json")).toContain('"./worker.ts"');
    expect(files.get(infra)).toContain('main: "../../apps/web/worker.ts",');
    expect(files.get(infra)).toContain(
      'NEXT_PUBLIC_SENTRY_DSN: Config.String("NEXT_PUBLIC_SENTRY_DSN")',
    );
    // next dev runs on Node.js, so the Node setup stays.
    expect(files.get("apps/web/src/instrumentation.ts")).toContain("onRequestError");
  });

  it("starts the SvelteKit SDK with initCloudflareSentryHandle", async () => {
    const files = await generate({ ...cloudflare, frontend: ["svelte"] });

    const hooks = files.get("apps/web/src/hooks.server.ts") ?? "";
    expect(hooks).toContain("Sentry.initCloudflareSentryHandle(");
    expect(hooks).not.toContain("Sentry.init(");
    expect(hooks.indexOf("initCloudflareSentryHandle")).toBeLessThan(
      hooks.indexOf("sentryHandle()"),
    );
    expect(files.has("apps/web/src/instrumentation.server.ts")).toBe(false);
    expect(files.get("apps/web/vite.config.ts")).not.toContain("tracing:");
  });

  it("adds a Cloudflare options file for Nuxt", async () => {
    const files = await generate({ ...cloudflare, frontend: ["nuxt"] });

    expect(files.get("apps/web/sentry.cloudflare.config.ts")).toContain("defineCloudflareOptions(");
    expect(files.has("apps/web/sentry.server.config.ts")).toBe(true);
    expect(json(files, "apps/web/package.json").dependencies?.["@sentry/cloudflare"]).toBeDefined();
    expect(files.get(infra)).toContain(
      'NUXT_PUBLIC_SENTRY_DSN: Config.String("NUXT_PUBLIC_SENTRY_DSN")',
    );
  });

  it("wraps the TanStack Start server entry", async () => {
    const files = await generate({ ...cloudflare, frontend: ["tanstack-start"] });

    const server = files.get("apps/web/src/server.ts") ?? "";
    expect(server).toContain("Sentry.withSentry(");
    expect(server).toContain("wrapFetchWithSentry(handler)");
    expect(json(files, "apps/web/package.json").dependencies?.["@sentry/cloudflare"]).toBeDefined();
  });

  it("reports TanStack Start server errors through Sentry's global middlewares", async () => {
    const plain = await generate({ ...cloudflare, frontend: ["tanstack-start"] });
    const start = plain.get("apps/web/src/start.ts") ?? "";
    expect(start).toContain("requestMiddleware: [sentryGlobalRequestMiddleware, csrfMiddleware]");
    expect(start).toContain("functionMiddleware: [sentryGlobalFunctionMiddleware]");

    // Clerk already owns start.ts; Sentry's middleware is prepended to its array.
    const clerk = await generate({ ...cloudflare, frontend: ["tanstack-start"], auth: "clerk" });
    const clerkStart = clerk.get("apps/web/src/start.ts") ?? "";
    expect(clerkStart).toContain("clerkMiddleware()");
    expect(clerkStart.indexOf("sentryGlobalRequestMiddleware,")).toBeLessThan(
      clerkStart.indexOf("clerkMiddleware()]"),
    );
    expect(clerkStart.match(/requestMiddleware:/g)).toHaveLength(1);
  });

  it("rejects Astro, whose Alchemy adapter @sentry/astro does not detect", async () => {
    const result = await runCreateTest({
      projectName: "sentry-astro-cloudflare",
      frontend: ["astro"],
      backend: "self",
      runtime: "none",
      api: "none",
      database: "none",
      orm: "none",
      webDeploy: "cloudflare",
      addons: ["sentry"],
    });
    expectError(result, "does not support Astro with '--web-deploy cloudflare'");
  });

  it("keeps Sentry outside evlog in the TanStack Start Worker entry", async () => {
    const result = await runCreateTest({
      projectName: "sentry-axiom-start-cloudflare",
      frontend: ["tanstack-start"],
      backend: "self",
      runtime: "none",
      api: "none",
      database: "none",
      orm: "none",
      webDeploy: "cloudflare",
      addons: ["sentry", "axiom"],
    });
    expectSuccess(result);
    const server = await fs.readFile(join(result.projectDir, "apps/web/src/server.ts"), "utf8");
    expect(server).toContain("withEvlog(");
    expect(server).toContain("app.fetch(request)");
    expect(server.indexOf("Sentry.withSentry(")).toBeLessThan(server.indexOf("withEvlog("));
  });
});

describe("PostHog addon generation", () => {
  for (const { frontend, packages, entry } of POSTHOG_FRONTENDS) {
    it(`initializes PostHog for ${frontend}`, async () => {
      const files = await generate({
        projectName: `posthog-${frontend}`,
        frontend: [frontend],
        addons: ["posthog"],
        ...selfOrServer(frontend),
      });

      const dependencies = json(files, "apps/web/package.json").dependencies ?? {};
      for (const name of packages) expect(dependencies[name]).toBeDefined();
      expect(files.get(entry)).toContain("POSTHOG_PROJECT_TOKEN");

      const env = files.get("apps/web/.env") ?? "";
      expect(env).toContain(`${PUBLIC_PREFIX[frontend]}POSTHOG_PROJECT_TOKEN=`);
      expect(env).toContain(`${PUBLIC_PREFIX[frontend]}POSTHOG_HOST=`);
    });
  }

  it("wraps React apps in PostHogProvider", async () => {
    const start = await generate({ frontend: ["tanstack-start"], addons: ["posthog"] });
    expect(start.get("apps/web/src/routes/__root.tsx")).toContain(
      "<PostHogProvider client={posthog}>",
    );

    const next = await generate({ frontend: ["next"], addons: ["posthog"] });
    expect(next.get("apps/web/src/components/providers.tsx")).toContain(
      "<PostHogProvider client={posthog}>",
    );
  });
});

describe("Sentry and PostHog together", () => {
  it("initializes both SDKs from shared client entry points", async () => {
    const files = await generate({ frontend: ["svelte"], addons: ["sentry", "posthog"] });

    const hooks = files.get("apps/web/src/hooks.client.ts") ?? "";
    expect(hooks).toContain("@sentry/sveltekit");
    expect(hooks).toContain("posthog.init(");
  });

  it("compose with evlog's server hooks and Next.js instrumentation", async () => {
    const svelte = await runCreateTest({
      projectName: "sentry-evlog-svelte",
      frontend: ["svelte"],
      backend: "self",
      runtime: "none",
      api: "orpc",
      auth: "better-auth",
      database: "sqlite",
      orm: "drizzle",
      addons: ["sentry", "evlog"],
    });
    expectSuccess(svelte);
    const hooks = await fs.readFile(
      join(svelte.projectDir, "apps/web/src/hooks.server.ts"),
      "utf8",
    );
    expect(hooks).toContain("createEvlogHooks(");
    expect(hooks).toContain("svelteKitHandler");
    expect(hooks).toContain("sequence(Sentry.sentryHandle(), appHandle)");
    expect(hooks.match(/@sentry\/sveltekit/g)).toHaveLength(1);
    expect(hooks.match(/export const handle\b/g)).toHaveLength(1);
    expect(
      hooks.match(/as handleError\b|export const handleError\b|export \{ handleError \}/g),
    ).toHaveLength(1);

    const next = await runCreateTest({
      projectName: "sentry-evlog-next",
      frontend: ["next"],
      backend: "self",
      runtime: "none",
      api: "none",
      database: "none",
      orm: "none",
      addons: ["sentry", "evlog"],
    });
    expectSuccess(next);
    const web = join(next.projectDir, "apps/web");
    // Next.js loads one instrumentation file; Sentry's runs evlog's hooks too.
    expect(await fs.pathExists(join(web, "instrumentation.ts"))).toBe(false);
    const instrumentation = await fs.readFile(join(web, "src/instrumentation.ts"), "utf8");
    expect(instrumentation).toContain("evlog.register()");
    expect(instrumentation).toContain("Sentry.captureRequestError(");
  });

  it("require a web frontend", () => {
    for (const addon of ["sentry", "posthog"] as const) {
      expect(validateAddonCompatibility(addon, ["native-bare"]).isCompatible).toBe(false);
      expect(validateAddonCompatibility(addon, ["next", "native-bare"]).isCompatible).toBe(true);
    }
  });
});
