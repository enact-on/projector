import type { I18nLibrary, ProjectConfig } from "@better-t-stack/types";

import type { JsonValue } from "../core/json-types";
import type { VirtualFileSystem } from "../core/virtual-fs";
import { addPackageDependency } from "../utils/add-deps";
import { getI18nextDeps } from "./i18n/i18next";
import { processI18nIntegrations } from "./i18n/integrations";
import { getLinguiDeps } from "./i18n/lingui";
import { getParaglideDeps } from "./i18n/paraglide";
import { processI18nRouting } from "./i18n/routing";
import { getWuchaleDeps } from "./i18n/wuchale";

type I18nDeps = (vfs: VirtualFileSystem, config: ProjectConfig) => void;

/**
 * One entry per library. Each library lane (L5a–L5d) fills out only its own
 * file, so library branches never edit the same lines.
 */
const I18N_LIBRARY_DEPS = {
  lingui: getLinguiDeps,
  paraglide: getParaglideDeps,
  i18next: getI18nextDeps,
  wuchale: getWuchaleDeps,
} satisfies Record<I18nLibrary, I18nDeps>;

/**
 * i18n dependency processing. Library deps come first, then the cross-library
 * concerns (routing L6, built-in localization L7), each in its own stub file
 * until its lane lands.
 */
export function processI18nDeps(vfs: VirtualFileSystem, config: ProjectConfig): void {
  const library = config.i18n;
  if (!library || library === "none") return;

  I18N_LIBRARY_DEPS[library](vfs, config);
  processI18nRouting(vfs, config);
  processI18nIntegrations(vfs, config);
  useNodeScriptRunner(vfs, config);
  addBunTestTypes(vfs, config);
}

const I18N_PACKAGE = "packages/i18n/package.json";

/**
 * The `i18n:*` scripts and the package tests are written for Bun's runner. On pnpm and npm the
 * project may not have Bun at all, so the scripts run through `tsx` and the tests through
 * Vitest (the test files import `vitest` there, see `shared/test`).
 */
function useNodeScriptRunner(vfs: VirtualFileSystem, config: ProjectConfig): void {
  if (config.packageManager === "bun") return;
  const pkg = vfs.readJson<{ scripts?: Record<string, string> }>(I18N_PACKAGE);
  if (!pkg?.scripts) return;
  const scripts: Record<string, string> = {};
  for (const [name, script] of Object.entries(pkg.scripts)) {
    scripts[name] = script
      .replace(/\bbun run (scripts\/\S+\.ts)/g, "tsx $1")
      .replace(/^bun test$/, "vitest run");
  }
  pkg.scripts = scripts;
  vfs.writeJson(I18N_PACKAGE, pkg);
  addPackageDependency({ vfs, packagePath: I18N_PACKAGE, devDependencies: ["tsx", "vitest"] });
}

const I18N_TSCONFIG = "packages/i18n/tsconfig.json";
const BASE_TSCONFIG = "packages/config/tsconfig.base.json";

/**
 * On Bun the package tests import `bun:test`, and `check-types` covers `test/` too. The shared
 * base tsconfig loads Bun's types only for the Bun runtime, so on any other runtime the package
 * adds them to the base's `types`.
 */
function addBunTestTypes(vfs: VirtualFileSystem, config: ProjectConfig): void {
  if (config.packageManager !== "bun") return;
  const baseTypes = vfs.readJson<{ compilerOptions?: { types?: string[] } }>(BASE_TSCONFIG)
    ?.compilerOptions?.types;
  if (!baseTypes || baseTypes.includes("bun")) return;
  const tsconfig = vfs.readJson<{ compilerOptions?: Record<string, JsonValue | undefined> }>(
    I18N_TSCONFIG,
  );
  if (!tsconfig) return;
  tsconfig.compilerOptions = { ...tsconfig.compilerOptions, types: [...baseTypes, "bun"] };
  vfs.writeJson(I18N_TSCONFIG, tsconfig as JsonValue);
  addPackageDependency({ vfs, packagePath: I18N_PACKAGE, devDependencies: ["@types/bun"] });
}
