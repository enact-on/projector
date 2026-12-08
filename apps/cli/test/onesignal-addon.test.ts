import { describe, expect, it } from "bun:test";

import { buildWorkspaceAppConfig } from "@better-t-stack/template-generator";
import { validateAddonCompatibility } from "@better-t-stack/types";

import { createVirtual } from "../src/index";
import { collectFiles } from "./setup";
import { expectError, runCreateTest } from "./test-utils";

type CreateOptions = Parameters<typeof createVirtual>[0];
type Frontend = NonNullable<CreateOptions["frontend"]>[number];

const baseConfig = {
  projectName: "onesignal-test",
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

/** A standalone Hono server, so auth works with every frontend. */
const honoBackend = {
  backend: "hono",
  runtime: "bun",
  database: "sqlite",
  orm: "drizzle",
  api: "orpc",
} satisfies Partial<CreateOptions>;

/** TanStack Router and React Router have no fullstack mode; the rest render through backend "self". */
function webOnly(frontend: Frontend): Partial<CreateOptions> {
  return frontend === "tanstack-router" || frontend === "react-router"
    ? { backend: "none", runtime: "none" }
    : {};
}

async function generate(overrides: Partial<CreateOptions>) {
  const result = await createVirtual({ ...baseConfig, ...overrides } as CreateOptions);
  if (result.isErr()) throw result.error;
  return collectFiles(result.value.root, result.value.root.path);
}

function file(files: Map<string, string>, path: string): string {
  const content = files.get(path);
  if (content === undefined) throw new Error(`Missing ${path}`);
  return content;
}

function dependencies(files: Map<string, string>, path: string): Record<string, string> {
  return (
    (JSON.parse(file(files, path)) as { dependencies?: Record<string, string> }).dependencies ?? {}
  );
}

const PUBLIC_PREFIX = {
  next: "NEXT_PUBLIC_",
  "tanstack-start": "VITE_",
  "tanstack-router": "VITE_",
  "react-router": "VITE_",
  nuxt: "NUXT_PUBLIC_",
  svelte: "PUBLIC_",
  solid: "VITE_",
  astro: "PUBLIC_",
} as const satisfies Partial<Record<Frontend, string>>;

/** Where each React frontend mounts the sync component. */
const REACT_FRONTENDS = [
  { frontend: "next", mount: "apps/web/src/components/providers.tsx" },
  { frontend: "tanstack-start", mount: "apps/web/src/routes/__root.tsx" },
  { frontend: "tanstack-router", mount: "apps/web/src/routes/__root.tsx" },
  { frontend: "react-router", mount: "apps/web/src/root.tsx" },
] as const satisfies ReadonlyArray<{ frontend: Frontend; mount: string }>;

/** Where the other web frontends start OneSignal from the shared SDK loader. */
const SDK_FRONTENDS = [
  { frontend: "nuxt", sync: "apps/web/app/plugins/onesignal.client.ts", lib: "apps/web/app/lib" },
  { frontend: "svelte", sync: "apps/web/src/lib/onesignal-sync.ts", lib: "apps/web/src/lib" },
  { frontend: "solid", sync: "apps/web/src/lib/onesignal-sync.ts", lib: "apps/web/src/lib" },
  { frontend: "astro", sync: "apps/web/src/components/OneSignal.astro", lib: "apps/web/src/lib" },
] as const satisfies ReadonlyArray<{ frontend: Frontend; sync: string; lib: string }>;

describe("OneSignal addon on React web frontends", () => {
  for (const { frontend, mount } of REACT_FRONTENDS) {
    it(`mounts the sync component for ${frontend}`, async () => {
      const files = await generate({
        frontend: [frontend],
        ...webOnly(frontend),
        addons: ["onesignal"],
      });

      expect(dependencies(files, "apps/web/package.json")["react-onesignal"]).toBeDefined();
      expect(files.has("apps/web/public/OneSignalSDKWorker.js")).toBe(true);
      expect(file(files, "apps/web/src/components/onesignal-sync.tsx")).toContain(
        `${PUBLIC_PREFIX[frontend]}ONESIGNAL_APP_ID`,
      );

      const root = file(files, mount);
      expect(root).toContain("<OneSignalSync />");
      expect(root).toContain('import { OneSignalSync } from "@/components/onesignal-sync"');
      expect(file(files, "apps/web/.env")).toContain(`${PUBLIC_PREFIX[frontend]}ONESIGNAL_APP_ID=`);
    });
  }

  it("keeps the Next.js client directive first in providers", async () => {
    const files = await generate({ frontend: ["next"], addons: ["onesignal"] });
    expect(file(files, "apps/web/src/components/providers.tsx").trimStart()).toStartWith(
      '"use client"',
    );
  });

  it("links the better-auth session user", async () => {
    const files = await generate({
      frontend: ["tanstack-router"],
      ...honoBackend,
      auth: "better-auth",
      addons: ["onesignal"],
    });
    const sync = file(files, "apps/web/src/components/onesignal-sync.tsx");
    expect(sync).toContain("authClient.useSession()");
    expect(sync).toContain("OneSignal.login(userId)");
    expect(sync).toContain("OneSignal.logout()");
    expect(sync).not.toContain("posthog");
  });

  it("links the Clerk user with each framework's Clerk package", async () => {
    const start = await generate({
      frontend: ["tanstack-start"],
      ...honoBackend,
      auth: "clerk",
      addons: ["onesignal"],
    });
    expect(file(start, "apps/web/src/components/onesignal-sync.tsx")).toContain(
      'import { useAuth } from "@clerk/tanstack-react-start"',
    );

    const reactRouter = await generate({
      frontend: ["react-router"],
      ...honoBackend,
      auth: "clerk",
      addons: ["onesignal"],
    });
    expect(file(reactRouter, "apps/web/src/components/onesignal-sync.tsx")).toContain(
      'import { useAuth } from "@clerk/react-router"',
    );
  });

  it("only starts OneSignal without auth", async () => {
    const files = await generate({
      frontend: ["tanstack-router"],
      ...webOnly("tanstack-router"),
      addons: ["onesignal"],
    });
    const sync = file(files, "apps/web/src/components/onesignal-sync.tsx");
    expect(sync).toContain("OneSignal.init(");
    expect(sync).not.toContain("OneSignal.login(");
  });

  it("identifies the signed-in user in PostHog when both addons are selected", async () => {
    const files = await generate({
      frontend: ["next"],
      database: "sqlite",
      orm: "drizzle",
      auth: "better-auth",
      addons: ["onesignal", "posthog"],
    });
    const sync = file(files, "apps/web/src/components/onesignal-sync.tsx");
    expect(sync).toContain("posthog.identify(userId)");
    expect(sync).toContain("posthog.reset()");
  });
});

describe("OneSignal addon on other web frontends", () => {
  for (const { frontend, sync, lib } of SDK_FRONTENDS) {
    it(`loads the web SDK for ${frontend}`, async () => {
      const files = await generate({
        frontend: [frontend],
        ...honoBackend,
        auth: "better-auth",
        addons: ["onesignal"],
      });

      expect(dependencies(files, "apps/web/package.json")["react-onesignal"]).toBeUndefined();
      expect(file(files, `${lib}/onesignal.ts`)).toContain("OneSignalSDK.page.js");
      expect(file(files, sync)).toContain("syncOneSignalUser(userId)");
      expect(file(files, "apps/web/.env")).toContain(`${PUBLIC_PREFIX[frontend]}ONESIGNAL_APP_ID=`);

      const worker = frontend === "svelte" ? "apps/web/static" : "apps/web/public";
      expect(files.has(`${worker}/OneSignalSDKWorker.js`)).toBe(true);
    });
  }

  it("loads the sync module from each framework's client entry", async () => {
    const svelte = await generate({ frontend: ["svelte"], addons: ["onesignal"] });
    expect(file(svelte, "apps/web/src/hooks.client.ts")).toContain(
      'import "#lib/onesignal-sync.ts"',
    );

    const solid = await generate({ frontend: ["solid"], ...honoBackend, addons: ["onesignal"] });
    expect(file(solid, "apps/web/src/App.tsx")).toContain('import "~/lib/onesignal-sync"');

    const astro = await generate({ frontend: ["astro"], addons: ["onesignal"] });
    expect(file(astro, "apps/web/src/layouts/Layout.astro")).toContain("<OneSignal />");

    const nuxt = await generate({ frontend: ["nuxt"], addons: ["onesignal"] });
    expect(file(nuxt, "apps/web/nuxt.config.ts")).toContain("onesignalAppId");
  });

  it("keeps hooks.client.ts free of PostHog and Sentry imports when only OneSignal is selected", async () => {
    const files = await generate({ frontend: ["svelte"], addons: ["onesignal"] });
    const hooks = file(files, "apps/web/src/hooks.client.ts");
    expect(hooks).not.toContain("posthog");
    expect(hooks).not.toContain("@sentry/sveltekit");
  });
});

describe("OneSignal addon on native frontends", () => {
  for (const frontend of ["native-bare", "native-uniwind", "native-unistyles"] as const) {
    it(`configures the Expo plugin and sync component for ${frontend}`, async () => {
      const files = await generate({
        frontend: [frontend],
        ...honoBackend,
        auth: "better-auth",
        addons: ["onesignal"],
      });

      const deps = dependencies(files, "apps/native/package.json");
      expect(deps["react-native-onesignal"]).toBeDefined();
      expect(deps["onesignal-expo-plugin"]).toBeDefined();

      // OneSignal's config plugin must come first.
      const appConfig = JSON.parse(file(files, "apps/native/app.json")) as {
        expo: { plugins: unknown[] };
      };
      expect(appConfig.expo.plugins[0]).toEqual(["onesignal-expo-plugin", { mode: "development" }]);

      const layout = file(files, "apps/native/app/_layout.tsx");
      expect(layout).toContain("<OneSignalSync />");
      expect(file(files, "apps/native/components/onesignal-sync.tsx")).toContain(
        "authClient.useSession()",
      );
      expect(file(files, "apps/native/.env")).toContain("EXPO_PUBLIC_ONESIGNAL_APP_ID=");
      expect(files.has("apps/web/public/OneSignalSDKWorker.js")).toBe(false);
    });
  }

  it("keeps the AI example's polyfills as the first import", async () => {
    const files = await generate({
      frontend: ["native-bare"],
      ...honoBackend,
      examples: ["ai"],
      addons: ["onesignal"],
    });
    const layout = file(files, "apps/native/app/_layout.tsx");
    expect(layout.trimStart()).toStartWith('import "@/polyfills"');
    expect(layout).toContain("<OneSignalSync />");
  });

  it("links the Clerk user in the Expo app", async () => {
    const files = await generate({
      frontend: ["native-uniwind"],
      ...honoBackend,
      auth: "clerk",
      addons: ["onesignal"],
    });
    expect(file(files, "apps/native/components/onesignal-sync.tsx")).toContain(
      'import { useAuth } from "@clerk/expo"',
    );
  });
});

describe("OneSignal addon validation", () => {
  it("rejects the PWA addon alongside OneSignal", async () => {
    const result = await runCreateTest({
      projectName: "onesignal-pwa",
      frontend: ["tanstack-router"],
      backend: "none",
      runtime: "none",
      api: "none",
      database: "none",
      orm: "none",
      addons: ["pwa", "onesignal"],
    });
    expectError(result, "service worker at the site root");
  });

  it("requires a web or native frontend", () => {
    expect(validateAddonCompatibility("onesignal", ["native-bare"]).isCompatible).toBe(true);
    expect(validateAddonCompatibility("onesignal", ["svelte"]).isCompatible).toBe(true);
    expect(validateAddonCompatibility("onesignal", ["none"]).isCompatible).toBe(false);
  });

  it("leaves OneSignal out of a generated backend app", () => {
    const config = { ...baseConfig, frontend: ["next"], addons: ["onesignal"] } as never;
    const backend = buildWorkspaceAppConfig({ kind: "backend", backend: "hono", config } as never);
    expect(backend.addons).not.toContain("onesignal");
    const mobile = buildWorkspaceAppConfig({
      kind: "mobile",
      frontend: "native-bare",
      config,
    } as never);
    expect(mobile.addons).toContain("onesignal");
  });
});
