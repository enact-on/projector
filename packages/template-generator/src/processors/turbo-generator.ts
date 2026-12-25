/**
 * Turbo.json Generator - Programmatically generates turbo.json configuration
 * Replaces the previous Handlebars template with type-safe TypeScript generation
 */

import {
  getLocalD1Owner,
  isAlchemyDeployTarget,
  usesTursoDevServer,
  type ProjectConfig,
} from "@better-t-stack/types";

import type { VirtualFileSystem } from "../core/virtual-fs";
import { getDbScriptSupport, type DbScriptSupport } from "../utils/db-scripts";
import { hasI18n, I18N_SCRIPT_NAMES } from "../utils/i18n";
import { getTestingTurboTasks } from "./testing";

interface TurboTask {
  dependsOn?: string[];
  inputs?: string[];
  outputs?: string[];
  cache?: boolean;
  persistent?: boolean;
  passThroughEnv?: string[];
  interactive?: boolean;
}

interface TurboTasks extends Record<string, TurboTask> {}

interface TurboConfig {
  $schema: string;
  ui: string;
  tasks: TurboTasks;
}

export function processTurboConfig(vfs: VirtualFileSystem, config: ProjectConfig): void {
  if (!config.addons.includes("turborepo")) return;

  const turboConfig = generateTurboConfig(config);
  vfs.writeFile("turbo.json", JSON.stringify(turboConfig, null, "\t"));
}

export function generateTurboConfig(config: ProjectConfig): TurboConfig {
  const { backend, dbSetup, webDeploy, serverDeploy, frontend } = config;

  const isConvex = backend === "convex";
  const dbSupport = getDbScriptSupport(config);
  const hasDatabase = dbSupport.hasDbScripts;
  const isDocker = dbSetup === "docker";
  const isSqliteLocal = usesTursoDevServer(config) && hasDatabase;
  const hasAlchemy =
    isAlchemyDeployTarget(webDeploy) ||
    isAlchemyDeployTarget(serverDeploy) ||
    config.addons.includes("axiom");
  const hasLocalD1 = getLocalD1Owner(config) === "wrangler";

  const tasks: TurboTasks = getBaseTasks(frontend, config.addons, backend);
  if (config.api === "orpc" && !["convex", "none"].includes(backend)) {
    tasks["check-types"] = { ...tasks["check-types"], outputs: ["dist/**"] };
  }

  if (config.addons.includes("sentry") && tasks.build) {
    // Sentry's build plugins read these to upload source maps; they must not change the cache key.
    tasks.build = {
      ...tasks.build,
      passThroughEnv: ["SENTRY_ORG", "SENTRY_PROJECT", "SENTRY_AUTH_TOKEN", "CI"],
    };
  }
  if (config.addons.includes("electrobun")) Object.assign(tasks, getElectrobunTasks());
  if (isConvex) Object.assign(tasks, getConvexTasks());
  if (!isConvex && hasDatabase) Object.assign(tasks, getDatabaseTasks(dbSupport, config.orm));
  if (isDocker) Object.assign(tasks, getDockerTasks());
  if (isSqliteLocal) Object.assign(tasks, getSqliteLocalTask());
  if (hasLocalD1) Object.assign(tasks, getLocalD1Task());
  if (hasAlchemy) {
    Object.assign(tasks, getDeployTasks());
    tasks.dev = { ...tasks.dev, passThroughEnv: ["ALCHEMY_STAGE"] };
  }
  if (hasI18n(config)) Object.assign(tasks, getI18nTasks());

  return {
    $schema: "https://turbo.build/schema.json",
    ui: "tui",
    tasks,
  };
}

function getBaseTasks(
  frontend: string[],
  addons: string[],
  backend: ProjectConfig["backend"],
): TurboTasks {
  // Build outputs per framework:
  // - Vite-based client apps: dist/**
  // - Next.js: .next/** excluding .next/cache/**
  // - Nuxt: .nuxt/**, .output/**
  const buildOutputs = ["dist/**"];

  if (frontend.includes("next")) {
    buildOutputs.push(".next/**", "!.next/cache/**");
  }

  if (frontend.includes("nuxt")) {
    buildOutputs.push(".nuxt/**", ".output/**");
  }

  // Solid and TanStack Start emit .output/** when built through Nitro (Docker, Vercel,
  // Prisma deploys); an unmatched glob just caches nothing.
  if (frontend.includes("solid") || frontend.includes("tanstack-start")) {
    buildOutputs.push(".output/**");
  }

  // React Router framework mode builds to build/client and build/server.
  if (frontend.includes("react-router")) {
    buildOutputs.push("build/**");
  }

  if (backend === "nitro" && !buildOutputs.includes(".output/**")) {
    buildOutputs.push(".output/**");
  }

  // SvelteKit outputs to .svelte-kit/** in addition to build/
  if (frontend.includes("svelte")) {
    buildOutputs.push(".svelte-kit/**", "build/**");
  }

  // Astro outputs to dist/**
  if (frontend.includes("astro")) {
    buildOutputs.push(".astro/**");
  }

  if (addons.includes("electrobun")) {
    buildOutputs.push("artifacts/**");
  }

  return {
    build: {
      dependsOn: ["^build"],
      inputs: ["$TURBO_DEFAULT$", ".env*"],
      outputs: buildOutputs,
    },
    lint: {
      dependsOn: ["^lint"],
    },
    "check-types": {
      dependsOn: ["^check-types"],
    },
    dev: {
      cache: false,
      persistent: true,
    },
    start: {
      dependsOn: ["build"],
      cache: false,
      persistent: true,
      // Runtime configuration comes from the host, so pass it all through; it never affects the build hash
      passThroughEnv: ["*"],
    },
    ...getTestingTurboTasks(addons),
  };
}

function getElectrobunTasks(): TurboTasks {
  return {
    "dev:hmr": {
      cache: false,
      persistent: true,
    },
    "build:stable": {
      dependsOn: ["^build"],
      inputs: ["$TURBO_DEFAULT$", ".env*"],
      outputs: ["artifacts/**", "build/**"],
    },
    "build:canary": {
      dependsOn: ["^build"],
      inputs: ["$TURBO_DEFAULT$", ".env*"],
      outputs: ["artifacts/**", "build/**"],
    },
  };
}

function getConvexTasks(): TurboTasks {
  return {
    "dev:setup": {
      cache: false,
      interactive: true,
    },
  };
}

function getDatabaseTasks(dbSupport: DbScriptSupport, orm: ProjectConfig["orm"]): TurboTasks {
  const tasks: TurboTasks = {};

  if (dbSupport.hasDbPush) {
    tasks["db:push"] = { cache: false, interactive: true };
  }

  if (dbSupport.hasDbSeed) {
    tasks["db:seed"] = { cache: false };
  }

  if (dbSupport.hasDbGenerate) {
    // prisma generate never prompts, and Vercel builds run it without a terminal
    tasks["db:generate"] = { cache: false, interactive: orm === "drizzle" };
  }

  if (dbSupport.hasDbMigrate) {
    tasks["db:migrate"] = { cache: false, interactive: true };
  }

  if (dbSupport.hasDbScripts) {
    // Applies committed migrations without prompting, so CI and deploys can run it without a
    // terminal; Turbo refuses interactive tasks there.
    tasks["db:migrate:deploy"] = { cache: false };
  }

  if (dbSupport.hasDbStudio) {
    tasks["db:studio"] = { cache: false, persistent: true };
  }

  return tasks;
}

function getDockerTasks(): TurboTasks {
  return {
    "db:start": {
      cache: false,
    },
    "db:stop": {
      cache: false,
    },
    "db:watch": {
      cache: false,
      persistent: true,
    },
    "db:down": {
      cache: false,
    },
  };
}

function getSqliteLocalTask(): TurboTasks {
  return {
    "db:local": {
      cache: false,
      persistent: true,
    },
  };
}

function getLocalD1Task(): TurboTasks {
  return {
    "db:migrate:local": {
      cache: false,
      interactive: true,
    },
  };
}

function getDeployTasks(): TurboTasks {
  return {
    deploy: {
      cache: false,
      interactive: true,
    },
    destroy: {
      cache: false,
      interactive: true,
    },
  };
}

function getI18nTasks(): TurboTasks {
  const tasks: TurboTasks = {};
  for (const script of I18N_SCRIPT_NAMES) {
    // No declared inputs/outputs across libraries; caching would go stale.
    tasks[script] = { cache: false };
  }
  return tasks;
}
