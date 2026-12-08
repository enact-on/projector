import type { Backend, Frontend } from "@better-t-stack/types";

import type { CreateInput } from "../src/types";

/**
 * Projects that together use every addon, each with one i18n library, and the
 * apps `generate app` adds to them. Provider addons are grouped by the deploy
 * target that gates them. Shared by the generate-app contract test and the
 * generated-builds samples, which install, typecheck and build the result.
 */
export type GenerateAppSpec =
  | { kind: "frontend" | "mobile"; name: string; frontend: Frontend }
  | { kind: "backend"; name: string; backend: Backend };

export type GenerateAppBundle = {
  name: string;
  config: CreateInput;
  apps: GenerateAppSpec[];
  /** packages/infra (Alchemy) runs apps in dev, so generated apps get a note to add them. */
  alchemy?: boolean;
  /**
   * The API server reads its env from Cloudflare Worker bindings, so a new
   * origin is a manual step rather than an env entry.
   */
  manualCors?: boolean;
};

const authed = {
  backend: "hono",
  runtime: "bun",
  api: "trpc",
  database: "sqlite",
  orm: "drizzle",
  auth: "better-auth",
  payments: "none",
  examples: ["todo"],
  dbSetup: "none",
  webDeploy: "none",
  serverDeploy: "none",
} satisfies CreateInput;

const i18nOptions = { sourceLocale: "en", locales: ["en", "fr"], translateSkill: false };

export const GENERATE_APP_BUNDLES: GenerateAppBundle[] = [
  {
    name: "gen-tooling-turbo-lingui",
    config: {
      ...authed,
      frontend: ["tanstack-router"],
      addons: [
        "turborepo",
        "biome",
        "husky",
        "mcp",
        "skills",
        "evlog",
        "pwa",
        "tauri",
        "starlight",
      ],
      i18n: "lingui",
      i18nOptions,
    },
    apps: [
      { kind: "frontend", name: "admin", frontend: "next" },
      { kind: "frontend", name: "landing", frontend: "react-router" },
      { kind: "backend", name: "worker", backend: "hono" },
      { kind: "mobile", name: "mobile", frontend: "native-uniwind" },
    ],
  },
  {
    name: "gen-tooling-nx-i18next",
    alchemy: true,
    config: {
      ...authed,
      frontend: ["next"],
      backend: "express",
      runtime: "node",
      api: "orpc",
      addons: ["nx", "ultracite", "lefthook", "axiom", "fumadocs", "wxt", "opentui", "electrobun"],
      i18n: "i18next",
      i18nOptions,
    },
    apps: [
      { kind: "frontend", name: "admin", frontend: "tanstack-router" },
      { kind: "frontend", name: "site", frontend: "solid" },
      { kind: "backend", name: "jobs", backend: "express" },
    ],
  },
  {
    name: "gen-vite-plus-paraglide",
    config: {
      ...authed,
      frontend: ["tanstack-router"],
      backend: "elysia",
      api: "orpc",
      addons: ["vite-plus", "oxlint", "varlock", "sentry", "posthog"],
      i18n: "paraglide",
      i18nOptions,
    },
    apps: [
      { kind: "frontend", name: "admin", frontend: "tanstack-start" },
      { kind: "frontend", name: "portal", frontend: "svelte" },
      { kind: "backend", name: "worker", backend: "elysia" },
    ],
  },
  {
    name: "gen-eslint-wuchale",
    config: {
      ...authed,
      frontend: ["svelte"],
      api: "orpc",
      addons: ["turborepo", "eslint", "lefthook"],
      i18n: "wuchale",
      i18nOptions,
    },
    apps: [
      { kind: "frontend", name: "admin", frontend: "svelte" },
      { kind: "frontend", name: "dash", frontend: "react-router" },
      { kind: "backend", name: "worker", backend: "fastify" },
    ],
  },
  {
    name: "gen-cloudflare-lingui",
    alchemy: true,
    manualCors: true,
    config: {
      ...authed,
      frontend: ["tanstack-router"],
      runtime: "workers",
      serverDeploy: "cloudflare",
      webDeploy: "cloudflare",
      dbSetup: "d1",
      addons: [
        "turborepo",
        "turnstile",
        "cloudflare-durable-objects",
        "cloudflare-containers",
        "cloudflare-sandboxes",
        "cloudflare-r2",
        "cloudflare-kv",
        "cloudflare-queues",
        "cloudflare-workers-ai",
        "cloudflare-ai-search",
        "cloudflare-flagship",
        "cloudflare-pipelines",
        "cloudflare-stream",
        "cloudflare-realtime-kit",
      ],
      i18n: "lingui",
      i18nOptions,
    },
    apps: [
      { kind: "frontend", name: "admin", frontend: "next" },
      { kind: "backend", name: "edge", backend: "hono" },
    ],
  },
  {
    name: "gen-aws-i18next",
    alchemy: true,
    config: {
      ...authed,
      frontend: ["tanstack-router"],
      database: "postgres",
      serverDeploy: "aws",
      addons: [
        "turborepo",
        "aws-lambda-microvm",
        "aws-s3",
        "aws-bedrock",
        "aws-sns",
        "aws-sqs",
        "aws-kinesis",
        "aws-eventbridge",
        "aws-scheduler",
        "aws-cloudfront",
        "aws-elasticache",
      ],
      i18n: "i18next",
      i18nOptions,
    },
    apps: [
      { kind: "frontend", name: "admin", frontend: "next" },
      { kind: "backend", name: "worker", backend: "hono" },
    ],
  },
  {
    name: "gen-fly-paraglide",
    alchemy: true,
    config: {
      ...authed,
      frontend: ["tanstack-router"],
      database: "postgres",
      serverDeploy: "fly",
      addons: ["turborepo", "fly-sprites", "fly-redis", "fly-tigris"],
      i18n: "paraglide",
      i18nOptions,
    },
    apps: [
      { kind: "frontend", name: "admin", frontend: "react-router" },
      { kind: "backend", name: "worker", backend: "hono" },
    ],
  },
  {
    name: "gen-railway-wuchale",
    alchemy: true,
    config: {
      ...authed,
      frontend: ["svelte"],
      api: "orpc",
      database: "postgres",
      serverDeploy: "railway",
      addons: ["turborepo", "railway-redis", "railway-buckets", "railway-sandboxes"],
      i18n: "wuchale",
      i18nOptions,
    },
    apps: [
      { kind: "frontend", name: "admin", frontend: "svelte" },
      { kind: "backend", name: "worker", backend: "hono" },
    ],
  },
  {
    name: "gen-neon-lingui",
    alchemy: true,
    config: {
      ...authed,
      frontend: ["tanstack-router"],
      database: "postgres",
      serverDeploy: "neon",
      addons: ["turborepo", "neon-ai-gateway", "neon-buckets"],
      i18n: "lingui",
      i18nOptions,
    },
    apps: [
      { kind: "frontend", name: "admin", frontend: "next" },
      { kind: "backend", name: "worker", backend: "hono" },
    ],
  },
  {
    name: "gen-prisma-i18next",
    alchemy: true,
    config: {
      ...authed,
      frontend: ["tanstack-router"],
      database: "postgres",
      orm: "prisma",
      serverDeploy: "prisma",
      addons: ["turborepo", "prisma-buckets"],
      i18n: "i18next",
      i18nOptions,
    },
    apps: [
      { kind: "frontend", name: "admin", frontend: "next" },
      { kind: "backend", name: "worker", backend: "hono" },
    ],
  },
];
