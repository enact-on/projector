/**
 * Add dependencies to a package.json in the virtual filesystem
 */

import type { JsonValue } from "../core/json-types";
import type { VirtualFileSystem } from "../core/virtual-fs";

type PackageJson = {
  name?: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  [key: string]: JsonValue | undefined;
};

export const dependencyVersionMap = {
  // TS 7 removes the compiler API required by vue-tsc, svelte-check and our tooling.
  typescript: "^6.0.3",

  "better-auth": "1.7.30",
  "@better-auth/core": "1.7.30",
  "@better-auth/drizzle-adapter": "1.7.30",
  "@better-auth/expo": "1.7.30",
  "@better-auth/passkey": "1.7.30",
  "@simplewebauthn/server": "^13.3.2",
  "react-qr-code": "^2.2.0",
  "@lingui/core": "6.9.1",
  "@lingui/react": "6.9.1",
  "@lingui/solid": "6.9.1",
  "@lingui/vite-plugin": "6.9.1",
  "@lingui/babel-plugin-lingui-macro": "6.9.1",
  "@lingui/metro-transformer": "6.9.1",
  "@lingui/cli": "6.9.1",
  "@lingui/swc-plugin": "6.7.1",
  "@lingui/format-po": "6.9.1",
  "@lingui/extractor-vue": "6.9.1",
  "@babel/core": "^7.29.7",
  "@inlang/paraglide-js": "2.27.0",
  "@inlang/paraglide-js-react": "^1.0.0",
  "@inlang/paraglide-js-svelte": "^1.0.0",
  "@inlang/paraglide-js-vue": "^1.0.0",
  "@inlang/paraglide-js-solid": "^1.0.0",
  i18next: "26.4.4",
  "react-i18next": "17.0.16",
  "i18next-vue": "5.4.0",
  "i18next-cli": "1.75.3",
  wuchale: "0.26.7",
  "@wuchale/jsx": "^0.13.0",
  "@wuchale/svelte": "^0.21.4",
  "@wuchale/astro": "^0.5.1",
  "@wuchale/json": "^0.3.0",
  "@better-auth/i18n": "1.7.12",
  "@clerk/localizations": "^4.23.0",
  "@nuxtjs/i18n": "^10.6.0",
  "@wxt-dev/i18n": "^0.2.8",
  "expo-localization": "~57.0.2",
  "@formatjs/intl-getcanonicallocales": "^3.2.12",
  "@formatjs/intl-locale": "^5.3.12",
  "@formatjs/intl-pluralrules": "^6.3.15",
  "@formatjs/intl-numberformat": "^9.4.3",
  "@formatjs/intl-datetimeformat": "^7.8.1",
  "@formatjs/intl-relativetimeformat": "^12.3.15",
  "@formatjs/intl-listformat": "^8.3.15",
  "@formatjs/intl-displaynames": "^7.3.15",

  "@clerk/backend": "^3.39.1",
  "@clerk/express": "^2.1.110",
  "@clerk/fastify": "^3.1.120",
  "@clerk/nextjs": "^7.15.1",
  "@clerk/react": "^6.22.2",
  "@clerk/react-router": "^3.7.22",
  "@react-router/express": "^8.5.1",
  "@clerk/tanstack-react-start": "^1.7.33",
  "@clerk/expo": "^4.18.9",

  "drizzle-orm": "1.0.0-rc.6",
  "drizzle-kit": "1.0.0-rc.6",
  "@electric-sql/pglite": "^0.6.4",
  // Intentional: drizzle-orm's planetscale-serverless driver still passes query params, which
  // @planetscale/database 2.0 rejects (drizzle-team/drizzle-orm#6398).
  "@planetscale/database": "^1.20.1",

  "@libsql/client": "0.18.0",
  libsql: "0.5.29",

  "@neondatabase/serverless": "^1.2.2",
  pg: "^8.23.1",
  postgres: "^4.3.0",
  "@types/pg": "^8.23.1",
  "@types/ws": "^8.18.2",
  ws: "^8.23.2",

  mysql2: "^3.27.0",
  "@aws-sdk/client-rds-data": "^3.1140.0",
  "@aws-sdk/client-s3": "^3.1143.0",
  "@aws-sdk/client-sqs": "^3.1143.0",
  "@aws-sdk/client-sns": "^3.1143.0",
  "@aws-sdk/client-kinesis": "^3.1143.0",
  "@aws-sdk/client-eventbridge": "^3.1143.0",
  "@aws-sdk/client-scheduler": "^3.1143.0",
  "@aws-sdk/client-lambda-microvms": "^3.1143.0",
  ioredis: "^6.0.0",

  "@prisma/client": "^7.10.1",
  prisma: "^7.10.1",
  "@prisma/adapter-d1": "^7.10.1",
  "@prisma/adapter-neon": "^7.10.1",
  "@prisma/adapter-mariadb": "^7.10.1",
  "@prisma/adapter-libsql": "^7.10.1",
  "@prisma/adapter-better-sqlite3": "^7.10.1",
  "@prisma/adapter-pg": "^7.10.1",
  "@prisma/adapter-ppg": "^7.10.1",
  "@prisma/adapter-planetscale": "^7.10.1",

  mongoose: "^9.13.6",

  "vite-plugin-pwa": "^2.0.0",
  "@vite-pwa/assets-generator": "^2.0.0",
  "workbox-window": "^7.4.1",

  "@tauri-apps/cli": "^2.13.1",

  "@biomejs/biome": "^2.6.11",

  oxlint: "^1.98.0",
  "@oxlint/plugins": "^1.97.0",
  oxfmt: "^0.83.0",
  "@shadcn/lint": "^0.2.5",
  "@google/design.md": "^0.4.0",

  eslint: "^10.11.0",
  "@eslint/js": "^10.0.1",
  "typescript-eslint": "^8.70.1",
  "eslint-config-prettier": "^10.1.8",
  prettier: "^3.9.9",
  globals: "^17.12.0",

  husky: "^9.1.7",
  "@typescript-eslint/parser": "^8.70.1",
  "dependency-cruiser": "^18.9.0",
  knip: "^6.53.0",
  stylelint: "^18.2.0",
  "stylelint-config-standard": "^41.1.0",
  "stylelint-order": "^9.0.0",
  "size-limit": "^14.3.0",
  "@size-limit/file": "^14.3.0",
  "rollup-plugin-visualizer": "^7.3.0",
  "eslint-plugin-boundaries": "^7.4.5",
  "eslint-import-resolver-typescript": "^4.4.6",
  "@commitlint/cli": "^21.3.0",
  "@commitlint/config-conventional": "^21.3.0",
  "@commitlint/types": "^21.3.0",
  lefthook: "^2.3.3",
  "lint-staged": "^17.7.0",

  tsx: "^4.23.16",
  "@types/node": "^26.6.12",
  portless: "^0.15.6",

  "@types/bun": "^1.4.5",

  "@elysiajs/node": "^1.4.5",

  "@elysiajs/cors": "^1.4.3",
  "@elysiajs/trpc": "^1.1.0",
  elysia: "^1.4.32",
  // Peer dep of elysia; Bun isolated linker won't install peers, so Node/tsx fails without it.
  "@sinclair/typebox": "^0.34.52",

  "@hono/node-server": "^2.1.13",
  "@hono/aws-lambda": "^1.0.2",
  "@hono/trpc-server": "^0.4.2",
  hono: "^5.0.3",

  cors: "^2.8.6",
  express: "^5.3.0",
  "@types/express": "^5.0.6",
  "@types/cors": "^2.8.19",

  fastify: "^5.12.10",
  "@fastify/cors": "^11.4.3",

  turbo: "^2.11.15",
  nx: "^24.1.1",
  "vite-plus": "1.10.0",
  "@voidzero-dev/vite-plus-core": "8.4.2000",
  rolldown: "1.5.0",
  unwasm: "^0.6.3",

  ai: "^7.1.6",
  "@ai-sdk/google": "^4.0.140",
  "@ai-sdk/vue": "^4.0.196",
  "@ai-sdk/svelte": "^5.0.196",
  "@ai-sdk/react": "^4.0.202",
  "@ai-sdk/devtools": "^1.0.100",
  streamdown: "^2.8.3",
  shiki: "^4.6.1",
  "@neon/ai-sdk-provider": "^0.10.0",
  "@ai-sdk/amazon-bedrock": "^5.0.102",

  "@orpc/server": "^1.17.3",
  "@orpc/client": "^1.17.3",
  "@orpc/openapi": "^1.17.3",
  "@orpc/zod": "^1.17.3",
  "@orpc/tanstack-query": "^1.17.3",

  "@trpc/tanstack-react-query": "^11.36.15",
  "@trpc/server": "^11.36.15",
  "@trpc/client": "^11.36.15",

  next: "^16.5.2",
  nitro: "3.0.260903-beta",

  convex: "^1.51.2",
  "@convex-dev/react-query": "^0.1.0",
  "@convex-dev/agent": "^0.7.13",
  "@convex-dev/polar": "^0.10.0",
  "convex-svelte": "^0.15.1",
  "convex-nuxt": "0.1.5",
  "convex-vue": "^0.1.5",
  "@convex-dev/better-auth": "^0.13.1",

  "@tanstack/svelte-query": "^6.4.10",
  "@tanstack/svelte-query-devtools": "^6.4.10",

  "@tanstack/vue-query-devtools": "^6.4.10",
  "@tanstack/vue-query": "^5.108.7",

  "@tanstack/react-query-devtools": "^5.108.7",
  "@tanstack/react-query": "^5.108.7",
  "@tanstack/react-form": "^1.33.6",
  "@tanstack/react-router-ssr-query": "^1.167.3",
  "@tanstack/svelte-form": "^1.33.6",

  // Keep this RC set and its exact Query Core dependency aligned (private class types).
  "@tanstack/solid-query": "6.0.0-rc.6",
  "@tanstack/query-core": "5.107.1",

  wrangler: "^4.173.1",
  "@cloudflare/vite-plugin": "2.0.3",
  "@opennextjs/cloudflare": "^1.20.17",
  "@sveltejs/adapter-cloudflare": "^9.0.1",
  "@sveltejs/adapter-node": "^6.0.7",
  "@sveltejs/adapter-vercel": "^7.0.5",
  "@cloudflare/workers-types": "^5.20261214.1",
  "@alchemy.run/frontend-frameworks": "2.0.0-beta.88",
  "@astrojs/node": "^11.2.1",
  "@astrojs/vercel": "^12.0.2",

  // exact pins: caret ranges on prereleases can resolve to stray npm test tags
  "@vercel/nft": "^1.11.23",
  alchemy: "2.0.0-beta.88",
  "@alchemy.run/axiom": "2.0.0-beta.88",
  "@alchemy.run/cloudflare": "2.0.0-beta.88",
  "@alchemy.run/neon": "2.0.0-beta.88",
  "@alchemy.run/planetscale": "2.0.0-beta.88",
  "@alchemy.run/prisma": "2.0.0-beta.88",
  effect: "4.2.1",
  "@effect/platform-node": "4.2.1",
  "@effect/platform-bun": "4.2.1",
  "@cloudflare/containers": "^0.3.7",
  "@cloudflare/sandbox": "0.12.6",
  "workers-ai-provider": "^4.0.0",
  "@aws-sdk/client-sesv2": "^3.910.0",
  "@alchemy.run/aws": "2.0.0-beta.88",

  "babel-preset-expo": "~58.0.30",
  dotenv: "^17.4.2",
  varlock: "1.26.0",
  "@varlock/vite-integration": "1.5.7",
  "@varlock/nextjs-integration": "2.0.1",
  "@varlock/nuxt-integration": "0.1.7",
  "@varlock/astro-integration": "1.4.7",
  "@varlock/expo-integration": "1.2.2",
  "@varlock/cloudflare-integration": "1.6.5",
  tsdown: "^0.23.10",

  // Testing addons (vitest, playwright, stryker)
  vitest: "^5.1.2",
  "@vitest/coverage-v8": "^5.1.2",
  "@testing-library/react": "^16.3.3",
  "@testing-library/dom": "^10.4.2",
  jsdom: "^31.0.1",
  "@vitejs/plugin-react": "^6.3.1",
  // Solid 2 support is only in the 1.0 prerelease line.
  "@solidjs/testing-library": "1.0.0-rc.2",
  "@testing-library/svelte": "^5.4.2",
  "@nuxt/test-utils": "^4.4.0",
  "@vue/test-utils": "^2.6.0",
  "happy-dom": "^21.0.4",
  "@playwright/test": "^1.65.2",
  "@stryker-mutator/core": "^10.1.1",
  "@stryker-mutator/vitest-runner": "^10.1.1",
  zod: "^4.6.7",

  "@polar-sh/better-auth": "^3.0.2",
  "@polar-sh/checkout": "^0.6.1",
  "@polar-sh/sdk": "^1.6.0",
  "@stripe/react-stripe-js": "^8.0.1",
  "@stripe/stripe-js": "^10.5.1",

  evlog: "^2.40.1",

  // Sentry ships every framework SDK from one monorepo at one version; keep them in lockstep.
  "@sentry/nextjs": "^11.23.0",
  "@sentry/tanstackstart-react": "^11.23.0",
  "@sentry/react": "^11.23.0",
  "@sentry/react-router": "^11.23.0",
  "@sentry/nuxt": "^11.23.0",
  "@sentry/sveltekit": "^11.23.0",
  "@sentry/solid": "^11.23.0",
  "@sentry/astro": "^11.23.0",
  "@sentry/hono": "^11.23.0",
  "@sentry/node": "^11.23.0",
  "@sentry/bun": "^11.23.0",
  "@sentry/elysia": "^11.23.0",
  "@sentry/cloudflare": "^11.23.0",
  "posthog-js": "^1.457.12",
  "@posthog/react": "^1.11.3",
  "@posthog/nuxt": "^1.11.0",

  "react-onesignal": "^3.6.0",
  "react-native-onesignal": "^5.6.1",
  "onesignal-expo-plugin": "^2.8.2",
  "@mastra/core": "^1.87.0",
  "@mastra/ai-sdk": "^1.12.2",
  "@mastra/libsql": "^1.34.0",
  "@mastra/memory": "^1.43.0",
  "@mastra/client-js": "^1.63.0",
  mastra: "^1.41.0",
  "@assistant-ui/react": "^0.15.38",
  "@assistant-ui/ai-sdk": "^0.0.20",
  "@assistant-ui/react-markdown": "^0.14.26",
  "@copilotkit/react-core": "^1.91.0",
  "@copilotkit/runtime": "^1.91.0",
  "@ag-ui/mastra": "^2.1.0",
  "@ag-ui/client": "^1.0.5",
  "@ag-ui/core": "^1.0.5",

  "@better-auth/stripe": "^1.7.6",
  stripe: "^22.6.2",
  "@dodopayments/better-auth": "^1.6.6",
  dodopayments: "^2.51.0",
  "@creem_io/better-auth": "^2.0.4",
  "@chargebee/better-auth": "^1.2.0",
  chargebee: "^3.34.0",
  "@commet/better-auth": "^8.1.0",
  "@commet/node": "^9.3.0",
  "autumn-js": "^1.3.19",
} as const;

export type AvailableDependencies = keyof typeof dependencyVersionMap;

export type AddDepsOptions = {
  vfs: VirtualFileSystem;
  packagePath: string;
  dependencies?: AvailableDependencies[];
  devDependencies?: AvailableDependencies[];
  updateExisting?: boolean;
  customDependencies?: Record<string, string>;
  customDevDependencies?: Record<string, string>;
};

/**
 * Add dependencies to a package.json file in the VFS
 */
export function addPackageDependency(options: AddDepsOptions): void {
  const {
    vfs,
    packagePath,
    dependencies = [],
    devDependencies = [],
    updateExisting = false,
    customDependencies = {},
    customDevDependencies = {},
  } = options;

  const pkgJson = vfs.readJson<PackageJson>(packagePath);
  if (!pkgJson) return;

  // Initialize if not present
  pkgJson.dependencies = pkgJson.dependencies || {};
  pkgJson.devDependencies = pkgJson.devDependencies || {};

  // Add regular dependencies
  for (const dep of dependencies) {
    if (updateExisting || !pkgJson.dependencies[dep]) {
      const version = dependencyVersionMap[dep as AvailableDependencies];
      if (!version) {
        throw new Error(
          `Missing version for dependency: ${dep}. Add it to dependencyVersionMap in add-deps.ts`,
        );
      }
      pkgJson.dependencies[dep] = version;
      // A package must not appear in both sections; runtime wins
      delete pkgJson.devDependencies[dep];
    }
  }

  // Add dev dependencies
  for (const dep of devDependencies) {
    const section: Record<string, string> = pkgJson.dependencies[dep]
      ? pkgJson.dependencies
      : pkgJson.devDependencies;
    if (updateExisting || !section[dep]) {
      const version = dependencyVersionMap[dep as AvailableDependencies];
      if (!version) {
        throw new Error(
          `Missing version for devDependency: ${dep}. Add it to dependencyVersionMap in add-deps.ts`,
        );
      }
      section[dep] = version;
      if (section === pkgJson.dependencies) delete pkgJson.devDependencies[dep];
    }
  }

  // Add custom dependencies (with specific versions)
  for (const [dep, version] of Object.entries(customDependencies)) {
    pkgJson.dependencies[dep] = version;
  }

  // Add custom dev dependencies (with specific versions)
  for (const [dep, version] of Object.entries(customDevDependencies)) {
    pkgJson.devDependencies[dep] = version;
  }

  vfs.writeJson(packagePath, pkgJson);
}
