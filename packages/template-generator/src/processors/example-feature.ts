import type { ProjectConfig } from "@better-t-stack/types";

import type { VirtualFileSystem } from "../core/virtual-fs";
import { processTemplatesFromPrefix, type TemplateData } from "../template-handlers/utils";
import { addPackageDependency } from "../utils/add-deps";

const ADDON = "example-feature";
const TEMPLATES = `addons/${ADDON}`;

/** Where the feature's own screens live; the i18n catalog is filled from their messages. */
const SCREENS = /^apps\/web\/src\/components\/(?:projects\/|app-shell\.|require-organization\.)/u;
const TRANSLATED_TEXT = /\bt\(("(?:[^"\\]|\\.)*")/gu;

export function hasExampleFeature(config: Pick<ProjectConfig, "addons">): boolean {
  return config.addons.includes(ADDON);
}

/**
 * The Projects feature: schema, queries and seed in packages/db, the router and shared input
 * schemas in packages/api, and the screens in apps/web. The router, schema index, permissions
 * and dashboard templates mention it themselves.
 */
export function processExampleFeatureTemplates(
  vfs: VirtualFileSystem,
  templates: TemplateData,
  config: ProjectConfig,
): void {
  const emit = (source: string, destination: string) =>
    processTemplatesFromPrefix(vfs, templates, `${TEMPLATES}/${source}`, destination, config);
  emit("db", "packages/db");
  emit("api", "packages/api");
  if (config.addons.includes("vitest")) emit("api-test", "packages/api");
  emit("ui", "packages/ui");
  emit("web/next", "apps/web");
}

export function processExampleFeatureDeps(vfs: VirtualFileSystem, config: ProjectConfig): void {
  if (!hasExampleFeature(config)) return;
  // The seed hashes passwords the way Better Auth checks them.
  addPackageDependency({
    vfs,
    packagePath: "packages/db/package.json",
    devDependencies: ["better-auth", "tsx"],
  });
  if (config.addons.includes("vitest")) {
    addPackageDependency({
      vfs,
      packagePath: "packages/api/package.json",
      devDependencies: ["@electric-sql/pglite", "drizzle-kit"],
    });
  }
}

/** The English messages these files translate. */
export function translatedMessages(sources: readonly string[]): string[] {
  const messages = new Set<string>();
  for (const source of sources) {
    for (const match of source.matchAll(TRANSLATED_TEXT)) {
      messages.add(JSON.parse(match[1]!) as string);
    }
  }
  return [...messages];
}

export function exampleFeatureMessages(vfs: VirtualFileSystem): string[] {
  const screens = vfs
    .getAllFiles()
    .filter((file) => SCREENS.test(file))
    .sort();
  return translatedMessages(screens.map((file) => vfs.readFile(file) ?? ""));
}
