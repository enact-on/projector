import { getSentryServerSetup, type ProjectConfig } from "@better-t-stack/types";

import type { JsonValue } from "../core/json-types";
import type { VirtualFileSystem } from "../core/virtual-fs";
import { addPackageDependency } from "../utils/add-deps";

type PackageJson = {
  scripts?: Record<string, string>;
  [key: string]: JsonValue | undefined;
};

export function processRuntimeDeps(vfs: VirtualFileSystem, config: ProjectConfig): void {
  const { runtime, backend, portless } = config;

  if (backend === "convex" || backend === "self" || runtime === "none") return;

  const serverPath = "apps/server/package.json";
  if (!vfs.exists(serverPath)) return;

  const pkgJson = vfs.readJson<PackageJson>(serverPath);
  if (!pkgJson) return;

  pkgJson.scripts = pkgJson.scripts || {};

  if (backend === "nitro") {
    pkgJson.scripts.dev = "nitro dev --port 3000";
    pkgJson.scripts.start =
      runtime === "workers" ? "nitro preview" : `${runtime} .output/server/index.mjs`;

    addPackageDependency({
      vfs,
      packagePath: serverPath,
      devDependencies: [runtime === "bun" ? "@types/bun" : "@types/node"],
    });
    vfs.writeJson(serverPath, pkgJson);
    return;
  }

  // Sentry must load before the app to instrument it, so it is preloaded by the runtime.
  const preloadSentry = getSentryServerSetup(config) === "preload";

  if (runtime === "bun") {
    pkgJson.scripts.dev = preloadSentry
      ? "bun run --hot --preload ./src/instrument.ts src/index.ts"
      : "bun run --hot src/index.ts";
    pkgJson.scripts.start = preloadSentry
      ? "bun run --preload ./dist/instrument.mjs dist/index.mjs"
      : "bun run dist/index.mjs";

    addPackageDependency({
      vfs,
      packagePath: serverPath,
      devDependencies: ["@types/bun"],
    });
  } else if (runtime === "node") {
    const sentryImport = preloadSentry ? "--import ./src/instrument.ts " : "";
    pkgJson.scripts.dev =
      portless === true
        ? `tsx watch --env-file=.env.development ${sentryImport}src/index.ts`
        : `tsx watch ${sentryImport}src/index.ts`;
    pkgJson.scripts.start = preloadSentry
      ? "node --import ./dist/instrument.mjs dist/index.mjs"
      : "node dist/index.mjs";

    addPackageDependency({
      vfs,
      packagePath: serverPath,
      devDependencies: ["tsx", "@types/node"],
    });

    if (backend === "hono") {
      addPackageDependency({
        vfs,
        packagePath: serverPath,
        dependencies: ["@hono/node-server"],
      });
    } else if (backend === "elysia") {
      addPackageDependency({
        vfs,
        packagePath: serverPath,
        dependencies: ["@elysiajs/node"],
      });
    }
  } else if (runtime === "lambda") {
    pkgJson.scripts.dev = "bun run --hot src/lambda.ts";
    pkgJson.scripts.start = "bun run src/lambda.ts";
  }

  vfs.writeJson(serverPath, pkgJson);

  if (runtime === "lambda") {
    addPackageDependency({
      vfs,
      packagePath: serverPath,
      customDevDependencies: { "@types/aws-lambda": "^8.10.163" },
    });

    // Hono 5 moved its runtime adapters out of `hono/<runtime>` into `@hono/*` packages.
    if (backend === "hono") {
      addPackageDependency({
        vfs,
        packagePath: serverPath,
        dependencies: ["@hono/aws-lambda"],
      });
    }
  }
}
