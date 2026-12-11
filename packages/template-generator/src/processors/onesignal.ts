import { ONESIGNAL_NATIVE_FRONTENDS, type ProjectConfig } from "@better-t-stack/types";
import { Node, Project, QuoteKind, SyntaxKind } from "ts-morph";

import type { JsonObject, JsonValue } from "../core/json-types";
import type { VirtualFileSystem } from "../core/virtual-fs";
import { addPackageDependency } from "../utils/add-deps";

/**
 * OneSignal addon: dependencies, and mounting the sync component that the
 * generator's other templates own. New files come from `template-handlers/addons.ts`.
 */

const WEB_PACKAGE = "apps/web/package.json";
const NATIVE_PACKAGE = "apps/native/package.json";
const NATIVE_APP_CONFIG = "apps/native/app.json";
const ONESIGNAL_REACT_FRONTENDS = ["next", "tanstack-start", "tanstack-router", "react-router"];
const ONESIGNAL_MODULE = "@/components/onesignal-sync";

function hasNativeFrontend(config: ProjectConfig): boolean {
  return config.frontend.some((frontend) => ONESIGNAL_NATIVE_FRONTENDS.includes(frontend));
}

export function processOneSignalDeps(vfs: VirtualFileSystem, config: ProjectConfig): void {
  if (!config.addons.includes("onesignal")) return;

  // Svelte, Solid, Nuxt and Astro load the web SDK from OneSignal's CDN without a package.
  if (
    vfs.exists(WEB_PACKAGE) &&
    config.frontend.some((frontend) => ONESIGNAL_REACT_FRONTENDS.includes(frontend))
  ) {
    addPackageDependency({ vfs, packagePath: WEB_PACKAGE, dependencies: ["react-onesignal"] });
  }

  if (vfs.exists(NATIVE_PACKAGE) && hasNativeFrontend(config)) {
    addPackageDependency({
      vfs,
      packagePath: NATIVE_PACKAGE,
      dependencies: ["react-native-onesignal", "onesignal-expo-plugin"],
    });
  }
}

export function processOneSignalWiring(vfs: VirtualFileSystem, config: ProjectConfig): void {
  if (!config.addons.includes("onesignal")) return;

  const frontend = config.frontend;
  if (frontend.includes("next")) {
    // Rendered inside every provider, including ClerkProvider from the root layout.
    mountBefore(vfs, "apps/web/src/components/providers.tsx", "<Toaster richColors />");
  }
  if (frontend.includes("react-router")) {
    mountAroundOutlet(vfs, "apps/web/src/root.tsx");
  }
  if (frontend.includes("tanstack-router") || frontend.includes("tanstack-start")) {
    mountAroundOutlet(vfs, "apps/web/src/routes/__root.tsx");
  }

  if (hasNativeFrontend(config)) {
    mountAroundNavigator(vfs, "apps/native/app/_layout.tsx");
    addOneSignalExpoPlugin(vfs);
  }
}

/** Adds the sync component's import after the file's existing imports. */
function addImport(path: string, content: string): string {
  const project = new Project({
    useInMemoryFileSystem: true,
    manipulationSettings: { quoteKind: QuoteKind.Double },
  });
  const source = project.createSourceFile(path, content);
  if (!source.getImportDeclaration(ONESIGNAL_MODULE)) {
    source.addImportDeclaration({
      namedImports: ["OneSignalSync"],
      moduleSpecifier: ONESIGNAL_MODULE,
    });
  }
  return source.getFullText();
}

/** Renders `<OneSignalSync />` before each occurrence of `marker`. */
function mountBefore(vfs: VirtualFileSystem, path: string, marker: string): void {
  const content = vfs.readFile(path);
  if (content === undefined || !content.includes(marker) || content.includes("<OneSignalSync")) {
    return;
  }
  vfs.writeFile(path, addImport(path, content.split(marker).join(`<OneSignalSync />\n${marker}`)));
}

/**
 * Renders `<OneSignalSync />` next to the routed content. A root route may render
 * `<Outlet />` as an expression (for example in a ternary); only there do both
 * need a fragment.
 */
function mountAroundOutlet(vfs: VirtualFileSystem, path: string): void {
  const content = vfs.readFile(path);
  if (content === undefined || content.includes("<OneSignalSync")) return;

  const project = new Project({ useInMemoryFileSystem: true });
  const source = project.createSourceFile(path, content);
  const outlets = source
    .getDescendantsOfKind(SyntaxKind.JsxSelfClosingElement)
    .filter((node) => node.getTagNameNode().getText() === "Outlet");
  if (outlets.length === 0) return;

  insertSyncBefore(outlets);
  vfs.writeFile(path, addImport(path, source.getFullText()));
}

/**
 * Puts `<OneSignalSync />` before each node: as a sibling where the node is a JSX
 * child, otherwise (a returned or conditional expression) inside a fragment.
 */
function insertSyncBefore(nodes: readonly Node[]): void {
  // Replace from the end so earlier nodes keep their positions.
  for (const node of [...nodes].reverse()) {
    const parent = node.getParent();
    const isChild = Node.isJsxElement(parent) || Node.isJsxFragment(parent);
    node.replaceWithText(
      isChild ? `<OneSignalSync />\n${node.getText()}` : `<><OneSignalSync />${node.getText()}</>`,
    );
  }
}

/**
 * Renders `<OneSignalSync />` next to the Expo Router navigator, which every root
 * layout variant renders inside its auth, data and theme providers. Uniwind's
 * layout renders the navigator through a `<StackLayout />` component.
 */
function mountAroundNavigator(vfs: VirtualFileSystem, path: string): void {
  const content = vfs.readFile(path);
  if (content === undefined || content.includes("<OneSignalSync")) return;

  const project = new Project({ useInMemoryFileSystem: true });
  const source = project.createSourceFile(path, content);
  const stackLayouts = source
    .getDescendantsOfKind(SyntaxKind.JsxSelfClosingElement)
    .filter((node) => node.getTagNameNode().getText() === "StackLayout");
  const stacks = source
    .getDescendantsOfKind(SyntaxKind.JsxElement)
    .filter((node) => node.getOpeningElement().getTagNameNode().getText() === "Stack");
  const navigators: Node[] = stackLayouts.length > 0 ? stackLayouts : stacks;
  if (navigators.length === 0) return;

  insertSyncBefore(navigators);
  vfs.writeFile(path, addImport(path, source.getFullText()));
}

type ExpoAppConfig = JsonObject & { expo?: JsonObject & { plugins?: JsonValue[] } };

/** OneSignal's config plugin must come first in the Expo plugins array. */
function addOneSignalExpoPlugin(vfs: VirtualFileSystem): void {
  const appConfig = vfs.readJson<ExpoAppConfig>(NATIVE_APP_CONFIG);
  if (!appConfig?.expo) return;
  const plugins = appConfig.expo.plugins ?? [];
  const hasPlugin = plugins.some(
    (plugin) =>
      plugin === "onesignal-expo-plugin" ||
      (Array.isArray(plugin) && plugin[0] === "onesignal-expo-plugin"),
  );
  if (hasPlugin) return;
  // "development" uses the APNs sandbox; switch to "production" for App Store and TestFlight builds.
  appConfig.expo.plugins = [["onesignal-expo-plugin", { mode: "development" }], ...plugins];
  vfs.writeJson(NATIVE_APP_CONFIG, appConfig);
}
