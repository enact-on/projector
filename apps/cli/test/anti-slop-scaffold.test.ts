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

describe("anti-slop rules on a fresh project", () => {
  it.each([...STACKS, ...I18N_STACKS])(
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
