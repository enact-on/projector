import type { CreateInput } from "../../src";
import { GENERATE_APP_BUNDLES, type GenerateAppSpec } from "../generate-app-bundles";

export type PackageManager = NonNullable<CreateInput["packageManager"]>;

/**
 * Checks beyond install, typecheck and build that a sample opts into by name.
 * Checks that follow from the stack itself (PWA, Solid, Axiom, Prisma hosting,
 * Clerk on TanStack Start, oRPC types) run for every sample whose config needs them.
 */
export type SampleCheck =
  /** Run `auth:generate` and keep the generated Better Auth schema in the build. */
  | "auth-generate"
  /** Boot TanStack Start and exercise sign-up, sessions and protected routes. */
  | "start-auth-runtime"
  /**
   * Boot the app and check the generated `orgProcedure` and `adminProcedure`: tenant isolation,
   * member roles, admin-only access, and that removed members lose access from every session.
   */
  | "tenancy-runtime"
  /**
   * Boot a multi-app Postgres project with user types and row-level security, and check app
   * access, custom roles, organization permissions and `ctx.withTenant`. Needs BTS_POSTGRES_URL.
   */
  | "access-runtime"
  /**
   * Run `bootstrap` on a fresh clone and an empty non-UTC database: `.env` files from their
   * examples, the database switched to UTC, the schema pushed. Needs BTS_POSTGRES_URL.
   */
  | "bootstrap"
  /**
   * Start the built API server with NODE_ENV unset everywhere, as a deployment that forgot it,
   * and check development-only behaviour stays off: Better Auth rate-limits sign-in.
   * Needs BTS_POSTGRES_URL.
   */
  | "production-default"
  /**
   * Run the web app's Playwright suite twice at once with different E2E_PORT_OFFSET values, as
   * parallel worktrees do: each run must reach its own server. A taken port fails the run.
   */
  | "e2e-ports"
  /**
   * Run `verify:fresh` on a clean checkout (no `.env`, no local database): install, bootstrap
   * and every check, in order. Uses SQLite, so it runs without a database server.
   */
  | "verify-fresh"
  /**
   * After `verify-fresh`: the project passes its own Prettier check, and a real browser signs up
   * with the verification link the server prints. Next.js with a separate server and pnpm.
   * Skips the browser without Chromium, unless BTS_REQUIRE_BROWSER=1.
   */
  | "first-run"
  /**
   * Run the generated tests of the `example-feature` addon, seed a new database, and use its
   * screens in a browser as the demo owner and member. Seed and browser need BTS_POSTGRES_URL.
   */
  | "example-feature"
  /**
   * Run `ultracite init` as `create` does on a real install (biome), then `ultracite fix`, and
   * require `ultracite check` to pass: a fresh project lints clean.
   */
  | "lint-clean"
  /**
   * Boot a project whose web apps each sign in through their own Better Auth instance and check,
   * in one browser, that a session from one app never opens another.
   */
  | "app-sessions-runtime"
  /** Boot Nuxt and check server-rendered sessions and private oRPC calls. */
  | "nuxt-auth-runtime"
  /** Boot the built Astro site and check its pages and assets. */
  | "astro-website"
  /** Boot the built Solid app and check rendering and RPC calls. */
  | "solid-runtime"
  /** Boot the Solid dev server and check it serves the app. */
  | "solid-dev-runtime"
  /** Typecheck the scaffold as generated, without the oRPC inference fixtures. */
  | "scaffold-types-only"
  /** Resolve explicit and platform-provided auth origins in a generated Vercel server. */
  | "vercel-server-env"
  /**
   * Run `generate app` for a second web app before install, so the workspace
   * typecheck and build cover it, and check it gets its own port and API origin.
   */
  | "generate-app";

type BuildSample = {
  name: string;
  packageManagers?: readonly PackageManager[];
  checks?: readonly SampleCheck[];
  config: Omit<CreateInput, "packageManager" | "projectName">;
  /** Apps added with `generate app` before install, so typecheck and build cover them. */
  generateApps?: readonly GenerateAppSpec[];
};

export type SelectedBuildSample = {
  name: string;
  packageManager: PackageManager;
  checks: readonly SampleCheck[];
  config: Omit<CreateInput, "projectName">;
  generateApps: readonly GenerateAppSpec[];
};

const baseConfig = {
  git: false,
  install: false,
  dbSetup: "none",
  webDeploy: "none",
  serverDeploy: "none",
  directoryConflict: "overwrite",
  disableAnalytics: true,
} satisfies Partial<CreateInput>;

const buildSamples: BuildSample[] = [
  ...(["none", "vercel"] as const).map(
    (webDeploy) =>
      ({
        name: webDeploy === "none" ? "vercel-server-only-env" : "vercel-combined-env",
        checks: ["vercel-server-env"],
        config: {
          ...baseConfig,
          frontend: ["tanstack-router"],
          backend: "hono",
          runtime: "node",
          database: "sqlite",
          orm: "drizzle",
          api: "orpc",
          auth: "better-auth",
          payments: "none",
          addons: [],
          webDeploy,
          serverDeploy: "vercel",
        },
      }) satisfies BuildSample,
  ),
  ...(["tanstack-router", "svelte"] as const).map(
    (frontend) =>
      ({
        name: `${frontend}-biome`,
        config: {
          ...baseConfig,
          frontend: [frontend],
          backend: "hono",
          runtime: "bun",
          database: "none",
          orm: "none",
          api: "orpc",
          auth: "none",
          payments: "none",
          addons: ["biome", "turborepo"],
        },
      }) satisfies BuildSample,
  ),
  ...(["none", "cloudflare"] as const).map(
    (webDeploy) =>
      ({
        name: `nuxt-self-orpc-auth${webDeploy === "cloudflare" ? "-cloudflare-d1" : ""}`,
        config: {
          ...baseConfig,
          frontend: ["nuxt"],
          backend: "self",
          runtime: "none",
          database: "sqlite",
          orm: "drizzle",
          api: "orpc",
          auth: "better-auth",
          payments: "none",
          addons: [],
          webDeploy,
          dbSetup: webDeploy === "cloudflare" ? "d1" : "none",
        },
      }) satisfies BuildSample,
  ),
  {
    name: "sveltekit-auth-evlog",
    config: {
      ...baseConfig,
      frontend: ["svelte"],
      backend: "self",
      runtime: "none",
      database: "sqlite",
      orm: "drizzle",
      api: "orpc",
      auth: "better-auth",
      payments: "none",
      addons: ["evlog"],
    },
  },
  {
    name: "sveltekit-cloudflare-d1",
    config: {
      ...baseConfig,
      frontend: ["svelte"],
      backend: "self",
      runtime: "none",
      database: "sqlite",
      orm: "drizzle",
      dbSetup: "d1",
      api: "orpc",
      auth: "none",
      payments: "none",
      addons: [],
      webDeploy: "cloudflare",
    },
  },
  ...(
    [
      { name: "sveltekit-default", packageManagers: ["bun", "npm", "pnpm"] },
      { name: "sveltekit-vercel", webDeploy: "vercel" },
      { name: "sveltekit-cloudflare", webDeploy: "cloudflare" },
      { name: "sveltekit-desktop", addons: ["tauri"] },
      { name: "sveltekit-convex", backend: "convex" },
      { name: "sveltekit-fullstack", backend: "self", api: "orpc", addons: ["evlog"] },
    ] satisfies Array<{
      name: string;
      packageManagers?: BuildSample["packageManagers"];
      webDeploy?: CreateInput["webDeploy"];
      addons?: CreateInput["addons"];
      backend?: CreateInput["backend"];
      api?: CreateInput["api"];
    }>
  ).map(
    (sample) =>
      ({
        name: sample.name,
        packageManagers: "packageManagers" in sample ? sample.packageManagers : ["bun"],
        config: {
          ...baseConfig,
          frontend: ["svelte"],
          backend: "backend" in sample ? sample.backend : "none",
          runtime: "none",
          database: "none",
          orm: "none",
          api: "api" in sample ? sample.api : "none",
          auth: "none",
          payments: "none",
          addons: "addons" in sample ? sample.addons : [],
          webDeploy: "webDeploy" in sample ? sample.webDeploy : "none",
        },
      }) satisfies BuildSample,
  ),
  {
    name: "react-router-server-auth-polar-types",
    packageManagers: ["bun"],
    config: {
      ...baseConfig,
      frontend: ["react-router"],
      backend: "hono",
      runtime: "node",
      database: "sqlite",
      orm: "drizzle",
      api: "orpc",
      auth: "better-auth",
      payments: "polar",
      addons: [],
      webDeploy: "docker",
      serverDeploy: "docker",
    },
  },
  {
    name: "svelte-server-auth-polar-types",
    packageManagers: ["bun"],
    config: {
      ...baseConfig,
      frontend: ["svelte"],
      backend: "self",
      runtime: "none",
      database: "sqlite",
      orm: "drizzle",
      api: "orpc",
      auth: "better-auth",
      payments: "polar",
      addons: [],
    },
  },
  ...(["native-bare", "native-uniwind", "native-unistyles"] as const).map(
    (frontend) =>
      ({
        name: `${frontend}-polar-types`,
        config: {
          ...baseConfig,
          frontend: [frontend],
          backend: "hono",
          runtime: "node",
          database: "sqlite",
          orm: "drizzle",
          api: "orpc",
          auth: "better-auth",
          payments: "polar",
          addons: [],
        },
      }) satisfies BuildSample,
  ),
  ...(["react-router", "nuxt", "svelte"] as const).map(
    (frontend) =>
      ({
        name: `${frontend}-polar-types`,
        config: {
          ...baseConfig,
          frontend: [frontend],
          backend: "hono",
          runtime: "node",
          database: "sqlite",
          orm: "drizzle",
          api: "orpc",
          auth: "better-auth",
          payments: "polar",
          addons: [],
        },
      }) satisfies BuildSample,
  ),
  {
    name: "next-self-orpc-prisma-polar",
    config: {
      ...baseConfig,
      frontend: ["next"],
      backend: "self",
      runtime: "none",
      database: "sqlite",
      orm: "prisma",
      api: "orpc",
      auth: "better-auth",
      payments: "polar",
      addons: ["none"],
    },
  },
  ...(
    [
      ["tanstack-start", "vercel"],
      ["nuxt", "none"],
      ["svelte", "none"],
    ] as const
  ).map(
    ([frontend, webDeploy]) =>
      ({
        name: `${frontend}-self-polar`,
        config: {
          ...baseConfig,
          frontend: [frontend],
          backend: "self",
          runtime: "none",
          database: "sqlite",
          orm: "drizzle",
          api: "orpc",
          auth: "better-auth",
          payments: "polar",
          addons: ["none"],
          webDeploy,
        },
      }) satisfies BuildSample,
  ),
  {
    name: "expo-orpc-auth",
    config: {
      ...baseConfig,
      frontend: ["native-bare"],
      backend: "hono",
      runtime: "bun",
      database: "sqlite",
      orm: "drizzle",
      api: "orpc",
      auth: "better-auth",
      payments: "none",
      addons: ["none"],
    },
  },
  ...(
    [
      // Docker builds Start into a Node server (.output) that the check boots.
      {
        name: "tanstack-start-self-orpc-tenancy",
        frontend: "tanstack-start",
        backend: "self",
        webDeploy: "docker",
      },
      {
        name: "hono-trpc-tenancy",
        frontend: "tanstack-router",
        backend: "hono",
        webDeploy: "none",
      },
    ] as const
  ).map(
    ({ name, frontend, backend, webDeploy }) =>
      ({
        name,
        checks: ["tenancy-runtime"],
        config: {
          ...baseConfig,
          frontend: [frontend],
          backend,
          runtime: backend === "self" ? "none" : "bun",
          database: "sqlite",
          orm: "drizzle",
          api: backend === "self" ? "orpc" : "trpc",
          auth: "better-auth",
          payments: "none",
          addons: ["turborepo", "auth-organization", "auth-admin"],
          webDeploy,
        },
      }) satisfies BuildSample,
  ),
  {
    name: "hono-trpc-access-pg",
    checks: ["bootstrap", "access-runtime", "production-default"],
    config: {
      ...baseConfig,
      apps: [
        { kind: "frontend", frontend: "tanstack-router" },
        { kind: "backend", backend: "hono", runtime: "bun" },
        { kind: "frontend", name: "admin", frontend: "tanstack-router" },
      ],
      database: "postgres",
      orm: "drizzle",
      api: "trpc",
      auth: "better-auth",
      payments: "none",
      addons: ["turborepo", "auth-organization", "auth-admin"],
      userRoles: [
        { name: "admin" },
        { name: "user", apps: ["web"] },
        { name: "vendor", profileTable: true, apps: ["web", "admin"] },
      ],
      rls: true,
    },
  },
  {
    name: "hono-trpc-app-sessions",
    checks: ["app-sessions-runtime"],
    config: {
      ...baseConfig,
      apps: [
        { kind: "frontend", frontend: "tanstack-router" },
        { kind: "backend", backend: "hono", runtime: "bun" },
        { kind: "frontend", name: "admin", frontend: "tanstack-router" },
      ],
      database: "sqlite",
      orm: "drizzle",
      api: "trpc",
      auth: "better-auth",
      payments: "none",
      addons: ["turborepo"],
      separateSessions: true,
    },
  },
  {
    name: "tanstack-start-self-auth",
    checks: ["auth-generate", "start-auth-runtime"],
    config: {
      ...baseConfig,
      frontend: ["tanstack-start"],
      backend: "self",
      runtime: "none",
      database: "sqlite",
      orm: "drizzle",
      api: "orpc",
      auth: "better-auth",
      payments: "none",
      addons: ["none"],
      webDeploy: "docker",
    },
  },
  {
    name: "tanstack-start-self-auth-evlog",
    config: {
      ...baseConfig,
      frontend: ["tanstack-start"],
      backend: "self",
      runtime: "none",
      database: "sqlite",
      orm: "drizzle",
      api: "orpc",
      auth: "better-auth",
      payments: "none",
      addons: ["evlog"],
      webDeploy: "docker",
    },
  },
  {
    name: "tanstack-start-axiom-pnpm",
    packageManagers: ["pnpm"],
    config: {
      ...baseConfig,
      frontend: ["tanstack-start"],
      backend: "self",
      runtime: "none",
      database: "none",
      orm: "none",
      api: "none",
      auth: "none",
      payments: "none",
      addons: ["axiom"],
    },
  },
  ...(["nuxt", "tanstack-start"] as const).map(
    (frontend) =>
      ({
        name: `${frontend}-axiom`,
        packageManagers: ["bun"] as const,
        config: {
          ...baseConfig,
          frontend: [frontend],
          backend: "self",
          runtime: "none",
          database: "none",
          orm: "none",
          api: "none",
          auth: "none",
          payments: "none",
          addons: ["axiom", "vite-plus"],
          webDeploy: "docker",
        },
      }) satisfies BuildSample,
  ),
  ...(["tanstack-router", "react-router", "next"] as const).map(
    (frontend) =>
      ({
        name: `${frontend}-pwa`,
        config: {
          ...baseConfig,
          frontend: [frontend],
          backend: "none",
          runtime: "none",
          database: "none",
          orm: "none",
          api: "none",
          auth: "none",
          payments: "none",
          addons: ["pwa"],
        },
      }) satisfies BuildSample,
  ),
  ...(["astro"] as const).map(
    (frontend) =>
      ({
        name: `${frontend}-frontend-only`,
        config: {
          ...baseConfig,
          frontend: [frontend],
          backend: "none",
          runtime: "none",
          database: "none",
          orm: "none",
          api: "none",
          auth: "none",
          payments: "none",
          addons: ["none"],
        },
      }) satisfies BuildSample,
  ),
  ...(["svelte", "nuxt", "next", "native-bare", "native-uniwind", "native-unistyles"] as const).map(
    (frontend) =>
      ({
        name: `${frontend}-auth`,
        checks: frontend === "nuxt" ? ["nuxt-auth-runtime"] : [],
        config: {
          ...baseConfig,
          frontend: [frontend],
          backend: "hono",
          runtime: "bun",
          database: "sqlite",
          orm: "drizzle",
          api: frontend === "next" ? "trpc" : "orpc",
          auth: "better-auth",
          payments: "none",
          addons: ["turborepo"],
        },
      }) satisfies BuildSample,
  ),
  {
    name: "react-convex-auth",
    config: {
      ...baseConfig,
      frontend: ["tanstack-router"],
      backend: "convex",
      runtime: "none",
      database: "none",
      orm: "none",
      api: "none",
      auth: "better-auth",
      payments: "none",
      addons: ["turborepo"],
    },
  },

  {
    name: "hono-trpc-drizzle",
    packageManagers: ["bun", "npm", "pnpm"],
    config: {
      ...baseConfig,
      frontend: ["tanstack-router"],
      backend: "hono",
      runtime: "bun",
      database: "sqlite",
      orm: "drizzle",
      api: "trpc",
      auth: "better-auth",
      payments: "none",
      addons: ["turborepo"],
    },
  },
  {
    name: "ultracite-lint-clean",
    packageManagers: ["pnpm"],
    checks: ["lint-clean"],
    config: {
      ...baseConfig,
      frontend: ["tanstack-router"],
      backend: "hono",
      runtime: "node",
      database: "postgres",
      orm: "drizzle",
      api: "orpc",
      auth: "better-auth",
      payments: "stripe",
      i18n: "lingui",
      i18nOptions: { sourceLocale: "en", locales: ["en", "fr"], translateSkill: false },
      addons: [
        "turborepo",
        "ultracite",
        "anti-slop",
        "auth-organization",
        "auth-social",
        "auth-emails",
        "auth-two-factor",
        "vitest",
        "stryker",
        "playwright",
        "knip",
        "env-check",
        "boundaries",
        "lefthook",
        "strict-hooks",
      ],
    },
  },
  {
    name: "tanstack-router-hono-quality-tooling",
    packageManagers: ["bun"],
    checks: ["verify-fresh"],
    config: {
      ...baseConfig,
      frontend: ["tanstack-router"],
      backend: "hono",
      runtime: "bun",
      database: "sqlite",
      orm: "drizzle",
      api: "orpc",
      auth: "better-auth",
      payments: "none",
      addons: [
        "turborepo",
        "boundaries",
        "dependency-cruiser",
        "knip",
        "bundle-analyzer",
        "env-check",
        "husky",
        "commitlint",
        "stylelint",
      ],
    },
  },
  {
    // Parallel worktrees run e2e at once, each on its own ports.
    name: "e2e-ports-worktrees",
    packageManagers: ["pnpm"],
    checks: ["e2e-ports"],
    config: {
      ...baseConfig,
      apps: [
        { kind: "frontend", frontend: "tanstack-router" },
        { kind: "frontend", name: "admin", frontend: "next" },
        { kind: "backend", backend: "hono", runtime: "node" },
      ],
      database: "none",
      orm: "none",
      api: "orpc",
      auth: "none",
      payments: "none",
      addons: ["turborepo", "playwright"],
    },
  },
  {
    // Two Next.js apps and i18next: knip needs a workspace for every app (factory-gaps B3), and
    // Stylelint resolves Tailwind's theme under pnpm's isolated installs.
    name: "next-apps-i18next-knip",
    packageManagers: ["pnpm"],
    config: {
      ...baseConfig,
      apps: [
        { kind: "frontend", frontend: "next" },
        { kind: "frontend", name: "admin", frontend: "next" },
        { kind: "backend", backend: "hono", runtime: "node" },
      ],
      database: "sqlite",
      orm: "drizzle",
      api: "orpc",
      auth: "better-auth",
      payments: "none",
      i18n: "i18next",
      i18nOptions: { sourceLocale: "en", locales: ["en", "fr"], translateSkill: false },
      addons: ["turborepo", "knip", "env-check", "auth-organization", "auth-admin", "stylelint"],
    },
  },
  {
    // Everything that touches the first sign-up: a separate server behind CORS, i18n headers,
    // verification emails with a provider that has no keys yet, and the strictest checks.
    name: "next-hono-ses-first-run",
    packageManagers: ["pnpm"],
    checks: ["verify-fresh", "first-run"],
    config: {
      ...baseConfig,
      apps: [
        { kind: "frontend", frontend: "next" },
        { kind: "backend", backend: "hono", runtime: "node" },
      ],
      database: "sqlite",
      orm: "drizzle",
      api: "orpc",
      auth: "better-auth",
      payments: "none",
      emailRenderer: "react-email",
      emailDeploy: "ses",
      i18n: "i18next",
      i18nOptions: { sourceLocale: "en", locales: ["en", "fr"], translateSkill: false },
      addons: [
        "turborepo",
        "eslint",
        "knip",
        "vitest",
        "playwright",
        "env-check",
        "auth-emails",
        "auth-organization",
      ],
    },
  },
  {
    // The example feature with everything that changes its code: row-level security,
    // translations, a separate server, and a second web app that must not get it.
    name: "next-hono-example-feature",
    packageManagers: ["pnpm"],
    checks: ["example-feature"],
    config: {
      ...baseConfig,
      apps: [
        { kind: "frontend", frontend: "next" },
        { kind: "frontend", name: "admin", frontend: "next" },
        { kind: "backend", backend: "hono", runtime: "node" },
      ],
      database: "postgres",
      orm: "drizzle",
      api: "orpc",
      auth: "better-auth",
      rls: true,
      payments: "none",
      i18n: "i18next",
      i18nOptions: { sourceLocale: "en", locales: ["en", "fr"], translateSkill: false },
      addons: [
        "turborepo",
        "eslint",
        "vitest",
        "playwright",
        "boundaries",
        "anti-slop",
        "stylelint",
        "dependency-cruiser",
        "knip",
        "auth-organization",
        "example-feature",
      ],
    },
  },
  {
    // The same feature in plain English, filtering by organization without row-level security.
    name: "next-self-example-feature",
    packageManagers: ["bun"],
    checks: ["example-feature"],
    config: {
      ...baseConfig,
      frontend: ["next"],
      backend: "self",
      runtime: "none",
      database: "postgres",
      orm: "drizzle",
      api: "orpc",
      auth: "better-auth",
      payments: "none",
      addons: ["turborepo", "vitest", "anti-slop", "auth-organization", "example-feature"],
    },
  },
  {
    // The stack the factory plugin generates, with the anti-slop rules: the scaffold passes them.
    name: "factory-next-apps-anti-slop",
    packageManagers: ["pnpm"],
    config: {
      ...baseConfig,
      apps: [
        { kind: "frontend", frontend: "next" },
        { kind: "frontend", name: "admin", frontend: "next" },
        { kind: "backend", backend: "hono", runtime: "node" },
      ],
      database: "postgres",
      orm: "drizzle",
      api: "orpc",
      auth: "better-auth",
      payments: "none",
      i18n: "none",
      addons: ["turborepo", "boundaries", "anti-slop", "auth-organization", "auth-admin"],
    },
  },
  {
    name: "next-self-prisma",
    checks: ["auth-generate"],
    config: {
      ...baseConfig,
      frontend: ["next"],
      backend: "self",
      runtime: "none",
      database: "sqlite",
      orm: "prisma",
      api: "trpc",
      auth: "better-auth",
      payments: "none",
      addons: ["turborepo", "boundaries"],
    },
  },
  {
    name: "tanstack-start-prisma-compute-artifact",
    checks: ["scaffold-types-only"],
    packageManagers: ["bun"],
    config: {
      ...baseConfig,
      frontend: ["tanstack-start"],
      backend: "self",
      runtime: "none",
      database: "none",
      orm: "none",
      webDeploy: "prisma",
      auth: "none",
      api: "orpc",
      payments: "none",
      addons: [],
    },
  },
  {
    name: "next-prisma-compute-artifact",
    checks: ["scaffold-types-only"],
    packageManagers: ["bun"],
    config: {
      ...baseConfig,
      frontend: ["next"],
      backend: "self",
      runtime: "none",
      database: "none",
      orm: "none",
      webDeploy: "prisma",
      auth: "none",
      api: "orpc",
      payments: "none",
      addons: [],
    },
  },
  {
    name: "astro-prisma-compute-artifact",
    checks: ["scaffold-types-only", "astro-website"],
    packageManagers: ["bun"],
    config: {
      ...baseConfig,
      frontend: ["astro"],
      backend: "self",
      runtime: "none",
      database: "none",
      orm: "none",
      webDeploy: "prisma",
      auth: "none",
      api: "orpc",
      payments: "none",
      addons: [],
    },
  },
  ...(["trpc", "orpc"] as const).map(
    (api) =>
      ({
        name: `next-hono-${api}-auth`,
        config: {
          ...baseConfig,
          frontend: ["next"],
          backend: "hono",
          runtime: "bun",
          database: "sqlite",
          orm: "drizzle",
          api,
          auth: "better-auth",
          payments: "none",
          addons: [],
          webDeploy: api === "trpc" ? "docker" : "none",
          serverDeploy: api === "trpc" ? "docker" : "none",
        },
      }) satisfies BuildSample,
  ),
  {
    name: "nuxt-orpc",
    config: {
      ...baseConfig,
      frontend: ["nuxt"],
      backend: "hono",
      runtime: "bun",
      database: "sqlite",
      orm: "drizzle",
      api: "orpc",
      auth: "none",
      payments: "none",
      addons: ["turborepo"],
    },
  },
  {
    name: "solid-v2-frontend-only",
    packageManagers: ["bun", "npm", "pnpm"],
    config: {
      ...baseConfig,
      frontend: ["solid"],
      backend: "none",
      runtime: "none",
      database: "none",
      orm: "none",
      api: "none",
      auth: "none",
      payments: "none",
      addons: ["none"],
    },
  },
  {
    name: "solid-v2-hono-bun-auth",
    config: {
      ...baseConfig,
      frontend: ["solid"],
      backend: "hono",
      runtime: "bun",
      database: "sqlite",
      orm: "drizzle",
      api: "orpc",
      auth: "better-auth",
      payments: "none",
      addons: ["turborepo"],
    },
  },
  {
    name: "solid-v2-express-node-mongoose-auth",
    config: {
      ...baseConfig,
      frontend: ["solid"],
      backend: "express",
      runtime: "node",
      database: "mongodb",
      orm: "mongoose",
      api: "orpc",
      auth: "better-auth",
      payments: "none",
      addons: ["turborepo"],
    },
  },
  {
    name: "solid-v2-fastify-node-prisma-polar",
    config: {
      ...baseConfig,
      frontend: ["solid"],
      backend: "fastify",
      runtime: "node",
      database: "postgres",
      orm: "prisma",
      api: "orpc",
      auth: "better-auth",
      payments: "polar",
      addons: ["turborepo"],
    },
  },
  {
    name: "solid-v2-elysia-bun",
    config: {
      ...baseConfig,
      frontend: ["solid"],
      backend: "elysia",
      runtime: "bun",
      database: "sqlite",
      orm: "drizzle",
      api: "orpc",
      auth: "none",
      payments: "none",
      addons: ["turborepo"],
    },
  },
  {
    name: "solid-v2-hono-workers-cloudflare",
    config: {
      ...baseConfig,
      frontend: ["solid"],
      backend: "hono",
      runtime: "workers",
      database: "sqlite",
      orm: "drizzle",
      api: "orpc",
      auth: "none",
      payments: "none",
      addons: ["turborepo"],
      serverDeploy: "cloudflare",
    },
  },
  {
    name: "solid-v2-self-orpc-no-auth",
    checks: ["solid-runtime", "solid-dev-runtime"],
    config: {
      ...baseConfig,
      frontend: ["solid"],
      backend: "self",
      runtime: "none",
      database: "sqlite",
      orm: "drizzle",
      api: "orpc",
      auth: "none",
      payments: "none",
      addons: ["turborepo"],
    },
  },
  {
    name: "solid-v2-self-orpc-auth",
    checks: ["solid-runtime"],
    config: {
      ...baseConfig,
      frontend: ["solid"],
      backend: "self",
      runtime: "none",
      database: "sqlite",
      orm: "drizzle",
      api: "orpc",
      auth: "better-auth",
      payments: "none",
      addons: ["turborepo"],
    },
  },
  {
    name: "solid-v2-self-cloudflare",
    config: {
      ...baseConfig,
      frontend: ["solid"],
      backend: "self",
      runtime: "none",
      database: "sqlite",
      orm: "drizzle",
      api: "orpc",
      auth: "better-auth",
      payments: "none",
      addons: ["turborepo"],
      dbSetup: "d1",
      webDeploy: "cloudflare",
    },
  },
  {
    name: "solid-v2-self-docker-pnpm",
    packageManagers: ["pnpm"],
    config: {
      ...baseConfig,
      frontend: ["solid"],
      backend: "self",
      runtime: "none",
      database: "sqlite",
      orm: "prisma",
      api: "orpc",
      auth: "better-auth",
      payments: "none",
      addons: ["turborepo"],
      webDeploy: "docker",
    },
  },
  {
    name: "solid-v2-self-vercel-npm",
    packageManagers: ["npm"],
    config: {
      ...baseConfig,
      frontend: ["solid"],
      backend: "self",
      runtime: "none",
      database: "postgres",
      orm: "drizzle",
      api: "orpc",
      auth: "better-auth",
      payments: "polar",
      addons: ["turborepo"],
      webDeploy: "vercel",
    },
  },
  {
    name: "solid-v2-prisma-web",
    config: {
      ...baseConfig,
      frontend: ["solid"],
      backend: "none",
      runtime: "none",
      database: "none",
      orm: "none",
      api: "none",
      auth: "none",
      payments: "none",
      addons: ["none"],
      webDeploy: "prisma",
    },
  },
  {
    name: "solid-v2-pwa",
    config: {
      ...baseConfig,
      frontend: ["solid"],
      backend: "none",
      runtime: "none",
      database: "none",
      orm: "none",
      api: "none",
      auth: "none",
      payments: "none",
      addons: ["pwa"],
    },
  },
  {
    name: "solid-v2-vite-plus",
    config: {
      ...baseConfig,
      frontend: ["solid"],
      backend: "hono",
      runtime: "bun",
      database: "none",
      orm: "none",
      api: "orpc",
      auth: "none",
      payments: "none",
      addons: ["vite-plus"],
    },
  },
  {
    name: "convex-clerk-react",
    config: {
      ...baseConfig,
      frontend: ["tanstack-router"],
      backend: "convex",
      runtime: "none",
      database: "none",
      orm: "none",
      api: "none",
      auth: "clerk",
      payments: "none",
      addons: ["turborepo"],
    },
  },
  {
    name: "prisma-react-router-web",
    packageManagers: ["bun", "npm"],
    config: {
      ...baseConfig,
      frontend: ["react-router"],
      backend: "none",
      runtime: "none",
      database: "none",
      orm: "none",
      api: "none",
      auth: "none",
      payments: "none",
      addons: ["none"],
      webDeploy: "prisma",
    },
  },
  {
    name: "prisma-sveltekit-web",
    packageManagers: ["pnpm"],
    config: {
      ...baseConfig,
      frontend: ["svelte"],
      backend: "none",
      runtime: "none",
      database: "none",
      orm: "none",
      api: "none",
      auth: "none",
      payments: "none",
      addons: ["none"],
      webDeploy: "prisma",
    },
  },
  {
    name: "react-router-clerk-fastify",
    config: {
      ...baseConfig,
      frontend: ["react-router"],
      backend: "fastify",
      runtime: "node",
      database: "sqlite",
      orm: "drizzle",
      api: "orpc",
      auth: "clerk",
      payments: "none",
      addons: ["turborepo"],
    },
  },
  {
    name: "next-clerk-self",
    config: {
      ...baseConfig,
      frontend: ["next"],
      backend: "self",
      runtime: "none",
      database: "sqlite",
      orm: "drizzle",
      api: "orpc",
      auth: "clerk",
      payments: "none",
      addons: [],
    },
  },
  {
    name: "next-clerk-convex",
    config: {
      ...baseConfig,
      frontend: ["next"],
      backend: "convex",
      runtime: "none",
      database: "none",
      orm: "none",
      api: "none",
      auth: "clerk",
      payments: "none",
      addons: [],
    },
  },
  {
    name: "tanstack-start-clerk-hono",
    config: {
      ...baseConfig,
      frontend: ["tanstack-start"],
      backend: "hono",
      runtime: "bun",
      database: "sqlite",
      orm: "drizzle",
      api: "trpc",
      auth: "clerk",
      payments: "none",
      addons: ["turborepo"],
    },
  },
  {
    name: "tanstack-start-convex-clerk",
    config: {
      ...baseConfig,
      frontend: ["tanstack-start"],
      backend: "convex",
      runtime: "none",
      database: "none",
      orm: "none",
      api: "none",
      auth: "clerk",
      payments: "none",
      addons: [],
    },
  },
  {
    name: "expo-clerk-express",
    config: {
      ...baseConfig,
      frontend: ["native-uniwind"],
      backend: "express",
      runtime: "node",
      database: "sqlite",
      orm: "drizzle",
      api: "trpc",
      auth: "clerk",
      payments: "none",
      addons: ["turborepo"],
    },
  },
  {
    name: "expo-convex-better-auth-polar",
    config: {
      ...baseConfig,
      frontend: ["native-bare"],
      backend: "convex",
      runtime: "none",
      database: "none",
      orm: "none",
      api: "none",
      auth: "better-auth",
      payments: "polar",
      addons: ["turborepo"],
    },
  },
  {
    name: "next-expo-convex-better-auth",
    config: {
      ...baseConfig,
      frontend: ["next", "native-uniwind"],
      backend: "convex",
      runtime: "none",
      database: "none",
      orm: "none",
      api: "none",
      auth: "better-auth",
      payments: "none",
      addons: ["turborepo"],
    },
  },
  {
    name: "workers-clerk-hono",
    config: {
      ...baseConfig,
      frontend: ["tanstack-router"],
      backend: "hono",
      runtime: "workers",
      database: "sqlite",
      orm: "drizzle",
      api: "trpc",
      auth: "clerk",
      payments: "none",
      addons: ["turborepo"],
      serverDeploy: "cloudflare",
    },
  },
  {
    name: "workers-d1",
    config: {
      ...baseConfig,
      frontend: ["tanstack-router"],
      backend: "hono",
      runtime: "workers",
      database: "sqlite",
      orm: "drizzle",
      api: "trpc",
      auth: "none",
      payments: "none",
      addons: ["turborepo"],
      dbSetup: "d1",
      serverDeploy: "cloudflare",
    },
  },
  {
    name: "workers-postgres-js",
    config: {
      ...baseConfig,
      frontend: ["tanstack-router"],
      backend: "hono",
      runtime: "workers",
      database: "postgres",
      orm: "drizzle",
      api: "orpc",
      auth: "better-auth",
      payments: "none",
      addons: ["turborepo"],
      serverDeploy: "cloudflare",
    },
  },
  {
    name: "generate-app-next-admin",
    checks: ["generate-app"],
    config: {
      ...baseConfig,
      frontend: ["tanstack-router"],
      backend: "hono",
      runtime: "bun",
      database: "sqlite",
      orm: "drizzle",
      api: "trpc",
      auth: "better-auth",
      payments: "none",
      addons: ["turborepo"],
    },
  },
  {
    // Astro builds only through Alchemy, so `generate app` adds it to the stack;
    // the infra typecheck covers the resource it inserts.
    name: "generate-app-cloudflare-astro",
    config: {
      ...baseConfig,
      frontend: ["tanstack-router"],
      backend: "hono",
      runtime: "workers",
      database: "sqlite",
      orm: "drizzle",
      api: "orpc",
      auth: "better-auth",
      payments: "none",
      addons: ["turborepo"],
      dbSetup: "d1",
      webDeploy: "cloudflare",
      serverDeploy: "cloudflare",
    },
    generateApps: [{ kind: "frontend", name: "site", frontend: "astro" }],
  },
  {
    name: "mcp-addon-next",
    config: {
      ...baseConfig,
      frontend: ["next"],
      backend: "hono",
      runtime: "bun",
      database: "sqlite",
      orm: "drizzle",
      api: "trpc",
      auth: "none",
      payments: "none",
      addons: ["turborepo", "mcp"],
    },
  },
];

function expandBuildSample(sample: BuildSample): SelectedBuildSample[] {
  const packageManagers = sample.packageManagers ?? ["bun"];
  return packageManagers.map((packageManager) => ({
    name: packageManagers.length > 1 ? `${sample.name}-${packageManager}` : sample.name,
    packageManager,
    checks: sample.checks ?? [],
    config: {
      ...sample.config,
      packageManager,
    },
    generateApps: sample.generateApps ?? [],
  }));
}

const varlockSamples = new Set([
  "tanstack-start-self-auth",
  "nuxt-auth",
  "next-prisma-compute-artifact",
  "sveltekit-default-pnpm",
  "prisma-sveltekit-web",
  "solid-v2-self-docker-pnpm",
  "solid-v2-self-vercel-npm",
  "workers-d1",
  "expo-orpc-auth",
  "astro-prisma-compute-artifact",
]);

export function getSelectedBuildSamples() {
  const sampleFilter = process.env.BTS_BUILD_SAMPLE_FILTER;
  const defaultSamples = [
    ...buildSamples,
    // Every addon, with each i18n library, plus the apps `generate app` adds.
    ...GENERATE_APP_BUNDLES.map((bundle): BuildSample => ({
      name: bundle.name,
      config: bundle.config,
      generateApps: bundle.apps,
    })),
  ].flatMap(expandBuildSample);
  const samples = [
    ...defaultSamples,
    ...defaultSamples
      .filter((sample) => varlockSamples.has(sample.name))
      .map((sample) => ({
        ...sample,
        name: `${sample.name}-varlock`,
        config: {
          ...sample.config,
          addons: [
            ...(sample.config.addons ?? []).filter((addon) => addon !== "none"),
            "varlock" as const,
          ],
        },
      })),
  ];
  // A comma-separated list selects every sample whose name contains one of the parts.
  const filters =
    sampleFilter
      ?.split(",")
      .map((part) => part.trim())
      .filter(Boolean) ?? [];
  let selected =
    filters.length > 0
      ? samples.filter((sample) => filters.some((part) => sample.name.includes(part)))
      : samples;
  if (selected.length === 0) {
    throw new Error(`No generated build samples matched BTS_BUILD_SAMPLE_FILTER=${sampleFilter}`);
  }
  const shard = process.env.BTS_BUILD_SAMPLE_SHARD;
  if (shard) {
    const match = /^(\d+)\/(\d+)$/.exec(shard);
    const index = Number(match?.[1]);
    const total = Number(match?.[2]);
    if (!match || index < 1 || index > total || total > samples.length) {
      throw new Error(`Invalid BTS_BUILD_SAMPLE_SHARD=${shard}; expected 1/N through N/N`);
    }
    selected = selected.filter((_, position) => position % total === index - 1);
  }
  return selected;
}
