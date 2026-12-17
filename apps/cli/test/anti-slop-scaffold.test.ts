import { describe, expect, it } from "bun:test";
import { join } from "node:path";

import { execa } from "execa";
import fs from "fs-extra";

import { create } from "../src/index";
import { SMOKE_DIR } from "./setup";

type CreateOptions = NonNullable<Parameters<typeof create>[1]>;

/** Projector's own Oxlint and plugin API, so the rules run without installing each project. */
const REPO_MODULES = join(import.meta.dir, "../../../node_modules");

const base = {
  packageManager: "pnpm",
  install: false,
  git: false,
  payments: "none",
  dbSetup: "none",
  webDeploy: "none",
  serverDeploy: "none",
  i18n: "none",
  directoryConflict: "overwrite",
  disableAnalytics: true,
} satisfies Partial<CreateOptions>;

const data = {
  database: "sqlite",
  orm: "drizzle",
  api: "orpc",
  auth: "better-auth",
} satisfies Partial<CreateOptions>;

const authed = { ...data, backend: "hono", runtime: "node" } satisfies Partial<CreateOptions>;

const factoryApps = [
  { kind: "frontend", frontend: "next" },
  { kind: "frontend", name: "admin", frontend: "next" },
  { kind: "backend", backend: "hono", runtime: "node" },
] satisfies CreateOptions["apps"];

/** Common stacks; together they cover each template the rules flagged. */
const STACKS: [name: string, config: Partial<CreateOptions>][] = [
  ["tanstack-router", { ...authed, frontend: ["tanstack-router"] }],
  [
    "react-router-trpc-prisma",
    {
      ...authed,
      frontend: ["react-router"],
      backend: "express",
      database: "postgres",
      orm: "prisma",
      api: "trpc",
    },
  ],
  [
    "tanstack-start-self",
    { ...authed, frontend: ["tanstack-start"], backend: "self", runtime: "none" },
  ],
  [
    "next-self-organization",
    {
      ...authed,
      frontend: ["next"],
      backend: "self",
      runtime: "none",
      database: "postgres",
      addons: ["auth-organization"],
    },
  ],
  ["next-clerk", { ...authed, frontend: ["next"], auth: "clerk", database: "postgres" }],
  ["svelte", { ...authed, frontend: ["svelte"] }],
  ["nuxt", { ...authed, frontend: ["nuxt"] }],
  ["solid", { ...authed, frontend: ["solid"] }],
  ["astro", { ...authed, frontend: ["astro"] }],
  ["native-bare", { ...authed, frontend: ["tanstack-router", "native-bare"] }],
  ["native-unistyles-trpc", { ...authed, frontend: ["native-unistyles"], api: "trpc" }],
  [
    "convex-native-uniwind",
    {
      frontend: ["tanstack-router", "native-uniwind"],
      backend: "convex",
      runtime: "none",
      database: "none",
      orm: "none",
      api: "none",
      auth: "better-auth",
    },
  ],
  [
    "stripe-social-vitest",
    {
      ...authed,
      frontend: ["tanstack-router"],
      database: "postgres",
      payments: "stripe",
      addons: ["auth-social", "auth-passkey", "auth-magic-link", "vitest"],
    },
  ],
  // The stack the factory plugin generates.
  [
    "factory",
    {
      ...data,
      apps: factoryApps,
      database: "postgres",
      addons: ["boundaries", "auth-organization", "auth-admin"],
    },
  ],
  // The same apps with Projector's quality addons, row-level security and user roles.
  [
    "factory-quality",
    {
      ...data,
      apps: factoryApps,
      database: "postgres",
      rls: true,
      userRoles: [{ name: "admin" }, { name: "user", apps: ["web"] }],
      addons: [
        "eslint",
        "husky",
        "commitlint",
        "dependency-cruiser",
        "knip",
        "boundaries",
        "vitest",
        "playwright",
        "env-check",
        "auth-organization",
        "auth-admin",
        "auth-two-factor",
        "auth-emails",
      ],
    },
  ],
];

const I18N_LIBRARIES = ["lingui", "paraglide", "i18next", "wuchale"] as const;

/** Each i18n library on the common frontends, then the surfaces and integrations only some emit. */
const I18N_STACKS: [name: string, config: Partial<CreateOptions>][] = [
  ...I18N_LIBRARIES.flatMap((library): [string, Partial<CreateOptions>][] => [
    [
      `i18n-${library}-tanstack-router`,
      { ...authed, frontend: ["tanstack-router"], i18n: library },
    ],
    [`i18n-${library}-next`, { ...authed, frontend: ["next"], i18n: library }],
  ]),
  // The stack the factory plugin generates, with i18next.
  [
    "i18n-factory-i18next",
    {
      ...data,
      apps: factoryApps,
      database: "postgres",
      addons: ["boundaries", "auth-organization", "auth-admin"],
      i18n: "i18next",
    },
  ],
  ["i18n-lingui-solid", { ...authed, frontend: ["solid"], i18n: "lingui" }],
  ["i18n-lingui-nuxt", { ...authed, frontend: ["nuxt"], i18n: "lingui" }],
  ["i18n-paraglide-svelte", { ...authed, frontend: ["svelte"], i18n: "paraglide" }],
  ["i18n-wuchale-svelte", { ...authed, frontend: ["svelte"], i18n: "wuchale" }],
  ["i18n-wuchale-react-router", { ...authed, frontend: ["react-router"], i18n: "wuchale" }],
  [
    "i18n-lingui-tanstack-start-native",
    {
      ...authed,
      frontend: ["tanstack-start", "native-bare"],
      backend: "self",
      runtime: "none",
      i18n: "lingui",
    },
  ],
  [
    "i18n-paraglide-next-clerk",
    { ...authed, frontend: ["next"], auth: "clerk", database: "postgres", i18n: "paraglide" },
  ],
  [
    "i18n-i18next-tanstack-router-clerk",
    { ...authed, frontend: ["tanstack-router"], auth: "clerk", i18n: "i18next" },
  ],
  [
    "i18n-lingui-next-prefix",
    {
      ...authed,
      frontend: ["next"],
      i18n: "lingui",
      i18nOptions: {
        sourceLocale: "en",
        locales: ["en", "fr"],
        routing: { strategy: "prefix", prefixDefaultLocale: false },
        translateSkill: false,
      },
    },
  ],
  [
    "i18n-i18next-next-domain",
    {
      ...authed,
      frontend: ["next"],
      i18n: "i18next",
      i18nOptions: {
        sourceLocale: "en",
        locales: ["en", "fr"],
        routing: {
          strategy: "domain",
          prefixDefaultLocale: false,
          domains: { en: "example.com", fr: "example.fr" },
        },
        translateSkill: false,
      },
    },
  ],
  [
    "i18n-wuchale-emails-shadcn",
    {
      ...authed,
      frontend: ["tanstack-router"],
      database: "postgres",
      emailRenderer: "react-email",
      shadcn: { preset: "nova" },
      addons: ["auth-emails"],
      i18n: "wuchale",
    },
  ],
  [
    "i18n-lingui-wxt",
    {
      ...authed,
      frontend: ["tanstack-router"],
      addons: ["wxt"],
      addonOptions: { wxt: { template: "react" } },
      i18n: "lingui",
    },
  ],
];

/** Web frontends that take the Sentry, PostHog and OneSignal addons, each with its own backend. */
const ADDON_WEB_FRONTENDS: [frontend: string, config: Partial<CreateOptions>][] = [
  ["next", { ...authed, frontend: ["next"] }],
  ["tanstack-start", { ...authed, frontend: ["tanstack-start"], backend: "self", runtime: "none" }],
  ["tanstack-router", { ...authed, frontend: ["tanstack-router"] }],
  ["react-router", { ...authed, frontend: ["react-router"] }],
  ["nuxt", { ...authed, frontend: ["nuxt"] }],
  ["svelte", { ...authed, frontend: ["svelte"] }],
  ["solid", { ...authed, frontend: ["solid"] }],
  ["astro", { ...authed, frontend: ["astro"] }],
];

/** A Hono server on Cloudflare Workers, with the web app on Cloudflare too. */
const cloudflare = {
  ...authed,
  backend: "hono",
  runtime: "workers",
  webDeploy: "cloudflare",
  serverDeploy: "cloudflare",
} satisfies Partial<CreateOptions>;

/** Turnstile needs Better Auth, the widget on Cloudflare, and a backend that can hold its secret. */
const turnstile = { ...cloudflare, addons: ["turnstile"] } satisfies Partial<CreateOptions>;

/** Sentry, PostHog (together the telemetry templates), Turnstile and OneSignal outputs. */
const ADDON_STACKS: [name: string, config: Partial<CreateOptions>][] = [
  ...ADDON_WEB_FRONTENDS.flatMap(([frontend, config]): [string, Partial<CreateOptions>][] => [
    [`sentry-${frontend}`, { ...config, addons: ["sentry"] }],
    [`posthog-${frontend}`, { ...config, addons: ["posthog"] }],
    [`telemetry-${frontend}`, { ...config, addons: ["sentry", "posthog"] }],
    [`onesignal-${frontend}`, { ...config, addons: ["onesignal"] }],
  ]),
  // The stack the factory plugin generates, with the telemetry addons it picks.
  [
    "telemetry-factory",
    {
      ...data,
      apps: factoryApps,
      database: "postgres",
      addons: ["boundaries", "auth-organization", "auth-admin", "sentry", "posthog"],
    },
  ],
  // Sentry's server SDK on the other standalone backends, and its Cloudflare entry points.
  [
    "sentry-express",
    { ...authed, frontend: ["tanstack-router"], backend: "express", addons: ["sentry"] },
  ],
  [
    "sentry-fastify",
    { ...authed, frontend: ["tanstack-router"], backend: "fastify", addons: ["sentry"] },
  ],
  [
    "sentry-elysia",
    {
      ...authed,
      frontend: ["tanstack-router"],
      backend: "elysia",
      runtime: "bun",
      addons: ["sentry"],
    },
  ],
  [
    "sentry-svelte-vercel",
    { ...authed, frontend: ["svelte"], webDeploy: "vercel", addons: ["sentry"] },
  ],
  ...(["next", "tanstack-start", "nuxt", "svelte"] as const).map(
    (frontend): [string, Partial<CreateOptions>] => [
      `sentry-${frontend}-cloudflare`,
      { ...cloudflare, frontend: [frontend], addons: ["sentry", "posthog"] },
    ],
  ),
  [
    "onesignal-native",
    { ...authed, frontend: ["tanstack-router", "native-bare"], addons: ["onesignal"] },
  ],
  ...(["next", "tanstack-router", "svelte", "solid", "astro", "nuxt"] as const).map(
    (frontend): [string, Partial<CreateOptions>] => [
      `turnstile-${frontend}`,
      { ...turnstile, frontend: [frontend] },
    ],
  ),
  ...(["next", "tanstack-start", "nuxt"] as const).map(
    (frontend): [string, Partial<CreateOptions>] => [
      `turnstile-${frontend}-self`,
      {
        ...turnstile,
        frontend: [frontend],
        backend: "self",
        runtime: "none",
        serverDeploy: "none",
      },
    ],
  ),
  // The widget reads the negotiated locale for its language.
  ...I18N_LIBRARIES.map((library): [string, Partial<CreateOptions>] => [
    `turnstile-i18n-${library}`,
    { ...turnstile, frontend: ["tanstack-router"], i18n: library },
  ]),
  ["turnstile-i18n-lingui-solid", { ...turnstile, frontend: ["solid"], i18n: "lingui" }],
  ["turnstile-i18n-lingui-nuxt", { ...turnstile, frontend: ["nuxt"], i18n: "lingui" }],
  ["turnstile-i18n-paraglide-svelte", { ...turnstile, frontend: ["svelte"], i18n: "paraglide" }],
  ["turnstile-i18n-paraglide-astro", { ...turnstile, frontend: ["astro"], i18n: "paraglide" }],
];

describe("anti-slop rules on a fresh project", () => {
  it.each([...STACKS, ...I18N_STACKS, ...ADDON_STACKS])(
    "%s passes lint:slop",
    async (name, config) => {
      const projectDir = join(SMOKE_DIR, `anti-slop-${name}`);
      const result = await create(projectDir, {
        ...base,
        ...config,
        addons: ["turborepo", ...(config.addons ?? []), "anti-slop"],
      } as CreateOptions);
      if (result.isErr()) throw result.error;
      // Its own repository, so Oxlint does not apply Projector's .gitignore (which ignores the
      // smoke directory).
      await execa("git", ["init", "--quiet"], { cwd: projectDir });
      // The plugin imports @oxlint/plugins; without an install, link Projector's copy.
      await fs.ensureSymlink(
        join(REPO_MODULES, "@oxlint/plugins"),
        join(projectDir, "node_modules/@oxlint/plugins"),
        "dir",
      );
      const lint = await execa(
        join(REPO_MODULES, ".bin/oxlint"),
        ["-c", ".oxlintrc.anti-slop.json", "-f", "unix"],
        { cwd: projectDir, reject: false, all: true },
      );
      expect(lint.all?.trim(), name).toBe("");
      expect(lint.exitCode, lint.all).toBe(0);
    },
    60_000,
  );
});
