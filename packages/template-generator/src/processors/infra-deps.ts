import { isAlchemyDeployTarget, isProviderAddon, type ProjectConfig } from "@better-t-stack/types";
import { parse, stringify } from "yaml";

import type { VirtualFileSystem } from "../core/virtual-fs";
import { addonAppDeps, addonInfraDeps } from "../generators/alchemy/addons";
import {
  ALCHEMY_PROVIDER_PACKAGES,
  createAlchemyDeploymentPlan,
  getAlchemyProviders,
  getPrismaWebsiteFramework,
} from "../generators/alchemy/plan";
import {
  addPackageDependency,
  dependencyVersionMap,
  type AvailableDependencies,
} from "../utils/add-deps";

// Alchemy declares its Effect dependencies as caret ranges (several are optional peers) and
// floats others through its own dependencies. A fresh install therefore hoists the newest
// matching release, e.g. `effect@4.1.0`, while the direct deps stay pinned to the version
// Alchemy was built against. Alchemy then loads a mixed Effect set and crashes while importing
// its platform peer (`Alchemy could not load the required peer dependency`). Pin every Effect
// package the generated infra can pull in, so one coherent version is installed everywhere.
const ALCHEMY_EFFECT_PACKAGES = [
  "effect",
  "@effect/platform-node",
  "@effect/platform-bun",
  "@effect/platform-node-shared",
  "@effect/sql-d1",
  "@effect/sql-libsql",
  "@effect/sql-mysql2",
  "@effect/sql-pg",
  "@effect/sql-sqlite-do",
  "@effect/vitest",
];

// Other tools pin their own Effect major: `@prisma/config` (behind `prisma generate`)
// depends on exactly `effect@3.20.0` and fails to load its config on Effect 4. Scope
// the `effect` override to dependents that declare a 4.x range, so Alchemy gets one
// coherent version while Prisma keeps its own.
const overrideKey = (name: string) => (name === "effect" ? "effect@^4" : name);

function alignAlchemyEffectPackages(vfs: VirtualFileSystem, config: ProjectConfig): void {
  const effectVersion = dependencyVersionMap.effect;
  const overrides = Object.fromEntries(
    ALCHEMY_EFFECT_PACKAGES.map((name) => [overrideKey(name), effectVersion]),
  );

  if (config.packageManager === "pnpm") {
    const path = "pnpm-workspace.yaml";
    const workspace = parse(vfs.readFile(path) ?? "") ?? {};
    workspace.overrides = { ...workspace.overrides, ...overrides };
    vfs.writeFile(path, stringify(workspace));
    return;
  }

  const pkg = vfs.readJson<{ overrides?: Record<string, string> }>("package.json");
  if (!pkg) return;
  pkg.overrides = { ...pkg.overrides, ...overrides };
  vfs.writeJson("package.json", pkg);
}

function isAvailableDependency(name: string): name is AvailableDependencies {
  return Object.hasOwn(dependencyVersionMap, name);
}

function resolveAddonDependencies(names: string[]): AvailableDependencies[] {
  return names.map((name) => {
    if (!isAvailableDependency(name)) {
      throw new Error(
        `Missing version for dependency: ${name}. Add it to dependencyVersionMap in add-deps.ts`,
      );
    }
    return name;
  });
}

function addonDevDependencies(config: ProjectConfig): AvailableDependencies[] {
  if (!config.addons.some(isProviderAddon)) return [];
  return resolveAddonDependencies(addonInfraDeps(createAlchemyDeploymentPlan(config)));
}

function addonAppDependencies(config: ProjectConfig): AvailableDependencies[] {
  if (!config.addons.some(isProviderAddon)) return [];
  return resolveAddonDependencies(addonAppDeps(createAlchemyDeploymentPlan(config)));
}

export function processInfraDeps(vfs: VirtualFileSystem, config: ProjectConfig): void {
  const infraPath = "packages/infra/package.json";
  if (!vfs.exists(infraPath)) return;

  const { serverDeploy, webDeploy } = config;
  if (getPrismaWebsiteFramework(config)) {
    addPackageDependency({
      vfs,
      packagePath: infraPath,
      devDependencies: ["@alchemy.run/frontend-frameworks", "@vercel/nft"],
    });
  }
  if (config.emailDeploy === "ses") {
    addPackageDependency({
      vfs,
      packagePath: infraPath,
      dependencies: ["@aws-sdk/client-sesv2"],
    });
  }
  if (webDeploy === "aws") {
    addPackageDependency({
      vfs,
      packagePath: infraPath,
      devDependencies: ["@alchemy.run/frontend-frameworks"],
    });
  }
  if (
    isAlchemyDeployTarget(serverDeploy) ||
    isAlchemyDeployTarget(webDeploy) ||
    config.addons.includes("axiom") ||
    config.emailDeploy === "ses"
  ) {
    addPackageDependency({
      vfs,
      packagePath: infraPath,
      devDependencies: [
        "alchemy",
        "effect",
        "@effect/platform-node",
        "@effect/platform-bun",
        config.addons.includes("varlock") ? "varlock" : "dotenv",
        ...getAlchemyProviders(createAlchemyDeploymentPlan(config)).map(
          (provider) => ALCHEMY_PROVIDER_PACKAGES[provider],
        ),
      ],
    });
    alignAlchemyEffectPackages(vfs, config);
  }

  const addonDeps = addonDevDependencies(config);
  if (addonDeps.length > 0) {
    addPackageDependency({
      vfs,
      packagePath: infraPath,
      devDependencies: addonDeps,
    });
  }

  const addonRuntimeDeps = addonAppDependencies(config);
  if (addonRuntimeDeps.length > 0) {
    const serverPath = "apps/server/package.json";
    const webPath = "apps/web/package.json";
    const packagePath = vfs.exists(serverPath)
      ? serverPath
      : vfs.exists(webPath)
        ? webPath
        : undefined;
    if (packagePath) {
      addPackageDependency({
        vfs,
        packagePath,
        dependencies: addonRuntimeDeps,
      });
    }
  }
}
