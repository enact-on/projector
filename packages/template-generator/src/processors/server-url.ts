import type { ProjectConfig } from "@better-t-stack/types";
import { dirname, join } from "pathe";

import type { VirtualFileSystem } from "../core/virtual-fs";

const SERVER_URL_IMPORT = /import \{ getServerUrl \} from "([^"]+)";/;
const SOURCE_FILE = /\.(?:ts|tsx|vue|svelte|astro)$/;
// App-local aliases resolve below the app's source root; SvelteKit's `$lib` is `src/lib`.
const SOURCE_ALIAS = /^(?:@|~)\//;
const SVELTE_LIB_ALIAS = /^\$lib\//;

const SHARED_PREAMBLE = `const TRAILING_SLASH = /\\/$/u;

/** Server-only variables; undefined in the browser. */
function serverEnv(): Record<string, string | undefined> | undefined {
  return typeof window === "undefined" && typeof process !== "undefined" ? process.env : undefined;
}
`;

const VERCEL_MODULE = `${SHARED_PREAMBLE}
/**
 * The server's base URL. Combined Vercel deploys serve the server under the web
 * app's own /api path, so a missing public server URL resolves to that prefix.
 */
export function getServerUrl(publicUrl: string | undefined): string {
  const env = serverEnv();
  if (env?.SERVER_URL) {
    return new URL("api", env.SERVER_URL).toString().replace(TRAILING_SLASH, "");
  }

  const url = (publicUrl || "/api").replace(TRAILING_SLASH, "");
  if (!url.startsWith("/")) {
    return url;
  }
  if (typeof window !== "undefined") {
    return \`\${window.location.origin}\${url}\`;
  }

  const vercelUrl =
    env?.VERCEL_ENV === "production"
      ? (env.VERCEL_PROJECT_PRODUCTION_URL ?? env.VERCEL_URL)
      : (env?.VERCEL_URL ?? env?.VERCEL_PROJECT_PRODUCTION_URL);
  if (vercelUrl) {
    const origin = vercelUrl.startsWith("http") ? vercelUrl : \`https://\${vercelUrl}\`;
    return \`\${origin}\${url}\`;
  }
  return \`http://localhost:3000\${url}\`;
}
`;

const DOCKER_MODULE = `${SHARED_PREAMBLE}
/** The server's base URL: SERVER_URL on the server, the public server URL in the browser. */
export function getServerUrl(publicUrl: string | undefined): string {
  const url = serverEnv()?.SERVER_URL || publicUrl;
  if (!url) {
    throw new Error(
      "The server URL is not set. Set the web app's public server URL variable, or SERVER_URL on the server.",
    );
  }
  return url.replace(TRAILING_SLASH, "");
}
`;

/** apps/web/src/lib/x.ts -> apps/web/src (apps/web/app in Nuxt). */
function sourceRoot(filePath: string): string | undefined {
  const [apps, app, root] = filePath.split("/");
  if (apps !== "apps" || !app || (root !== "src" && root !== "app")) return undefined;
  return `${apps}/${app}/${root}`;
}

function modulePath(importer: string, specifier: string): string | undefined {
  if (specifier.startsWith(".")) return `${join(dirname(importer), specifier)}.ts`;
  const root = sourceRoot(importer);
  if (!root) return undefined;
  const local = specifier.replace(SVELTE_LIB_ALIAS, "lib/");
  if (local === specifier && !SOURCE_ALIAS.test(specifier)) return undefined;
  return `${root}/${local.replace(SOURCE_ALIAS, "")}.ts`;
}

/**
 * Writes the one `getServerUrl` module each web app imports, instead of a copy of
 * the function in every file that needs the server's URL.
 */
export function processServerUrlModules(vfs: VirtualFileSystem, config: ProjectConfig): void {
  if (config.webDeploy !== "vercel" && config.webDeploy !== "docker") return;
  const content = config.webDeploy === "vercel" ? VERCEL_MODULE : DOCKER_MODULE;
  for (const file of vfs.getAllFiles()) {
    if (!file.startsWith("apps/") || !SOURCE_FILE.test(file)) continue;
    const specifier = SERVER_URL_IMPORT.exec(vfs.readFile(file) ?? "")?.[1];
    if (!specifier) continue;
    const target = modulePath(file, specifier);
    if (target && !vfs.fileExists(target)) vfs.writeFile(target, content);
  }
}
