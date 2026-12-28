/**
 * Typechecks the files a workspace's own tsconfig leaves out: tests, scripts and config
 * files. Packages built with `tsc -b` keep tests out of their emitted declarations, and
 * some only include `src`, so `check-types` never sees them. A workspace that emits gets a
 * `tsconfig.test.json` covering them without emitting, and `check-types` runs it too; one
 * that does not emit has its own include widened. Both kinds of check are incremental.
 */

import type { JsonValue } from "../core/json-types";
import type { VirtualFileSystem } from "../core/virtual-fs";

const TS_FILE = /\.(?:c|m)?tsx?$/;
const TEST_FILE = /(?:^|\/)(?:test|tests|__tests__|e2e)\/|\.(?:test|spec)\.[cm]?tsx?$/;
/** Directories that hold generated or installed code, never source. */
const SKIPPED_DIRS = new Set([
  "node_modules",
  "dist",
  "build",
  "coverage",
  ".turbo",
  ".output",
  ".next",
  ".nuxt",
  ".svelte-kit",
  ".astro",
  ".expo",
]);

export const TEST_TSCONFIG = "tsconfig.test.json";

interface TsConfig {
  compilerOptions?: { composite?: boolean };
  include?: string[];
  exclude?: string[];
  [key: string]: JsonValue | undefined;
}

interface PackageJson {
  scripts?: Record<string, string>;
  [key: string]: JsonValue | undefined;
}

/** Where `tsc` keeps what it found, so the next check only looks at what changed since. */
const BUILD_INFO_DIR = "node_modules/.cache/tsc";

/** `tsc --noEmit` that starts from the last run. Every fault is still reported each time. */
export const INCREMENTAL_TYPE_CHECK = `tsc --noEmit --incremental --tsBuildInfoFile ${BUILD_INFO_DIR}/tsconfig.tsbuildinfo`;

function processIncrementalTypeCheck(vfs: VirtualFileSystem): void {
  for (const file of vfs.getAllFiles()) {
    if (!/^(?:apps|packages)\/[^/]+\/package\.json$/.test(file)) continue;
    const pkg = vfs.readJson<PackageJson>(file);
    const checkTypes = pkg?.scripts?.["check-types"];
    if (!pkg || !checkTypes) continue;
    const incremental = checkTypes.replace(
      /(^|&& )tsc --noEmit(?= &&|$)/,
      (_, before: string) => `${before}${INCREMENTAL_TYPE_CHECK}`,
    );
    if (incremental === checkTypes) continue;
    pkg.scripts = { ...pkg.scripts, "check-types": incremental };
    vfs.writeJson(file, pkg as JsonValue);
  }
}

/** tsconfig include/exclude pattern as a regular expression over workspace-relative paths. */
function patternToRegExp(pattern: string): RegExp {
  let glob = pattern.replace(/^\.\//, "").replace(/\/$/, "");
  // A pattern without a wildcard or an extension names a directory and covers all of it.
  if (!/[*?]/.test(glob) && !/\.[a-z]+$/i.test(glob)) glob = `${glob}/**/*`;
  let source = "";
  for (let i = 0; i < glob.length; i++) {
    const char = glob[i]!;
    if (glob.startsWith("**/", i)) {
      source += "(?:.*/)?";
      i += 2;
    } else if (char === "*") source += "[^/]*";
    else if (char === "?") source += "[^/]";
    else source += char.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${source}$`);
}

function matchesAny(path: string, patterns: readonly string[]): boolean {
  return patterns.some((pattern) => patternToRegExp(pattern).test(path));
}

/** The TypeScript files of one workspace, relative to it. */
function workspaceSources(files: readonly string[], dir: string): string[] {
  return files
    .filter((file) => file.startsWith(`${dir}/`) && TS_FILE.test(file))
    .map((file) => file.slice(dir.length + 1))
    .filter((file) => !file.split("/").some((segment) => SKIPPED_DIRS.has(segment)));
}

/** The include entry that covers `file`: its top-level directory, or the file itself. */
function coveringPattern(file: string): string {
  const slash = file.indexOf("/");
  return slash === -1 ? file : `${file.slice(0, slash)}/**/*`;
}

export function processTestTypecheck(vfs: VirtualFileSystem): void {
  processIncrementalTypeCheck(vfs);
  const files = vfs.getAllFiles();
  const workspaces = files
    .filter((file) => /^(?:apps|packages)\/[^/]+\/tsconfig\.json$/.test(file))
    .map((file) => file.slice(0, -"/tsconfig.json".length));

  for (const dir of workspaces) {
    const tsconfig = vfs.readJson<TsConfig>(`${dir}/tsconfig.json`);
    // Without its own include, a tsconfig covers the whole workspace or inherits a
    // framework's include (Nuxt, SvelteKit, Astro); either way there is nothing to add.
    if (!tsconfig?.include) continue;
    const exclude = tsconfig.exclude ?? [];
    // An exclusion is deliberate (a Worker entry over build output, a service worker) unless
    // it only hides tests from a declaration build.
    const missing = workspaceSources(files, dir).filter((file) =>
      matchesAny(file, exclude) ? TEST_FILE.test(file) : !matchesAny(file, tsconfig.include!),
    );
    if (missing.length === 0) continue;

    const include = [
      ...new Set([
        ...tsconfig.include,
        // Files the include matches only need their exclusion lifted.
        ...missing.filter((file) => !matchesAny(file, tsconfig.include!)).map(coveringPattern),
      ]),
    ];
    // Lift only the exclusions that hid the tests above.
    const keptExclude = exclude.filter(
      (pattern) => !missing.some((file) => matchesAny(file, [pattern])),
    );

    if (!tsconfig.compilerOptions?.composite) {
      // Nothing is emitted, so the workspace's own checker (tsc, svelte-check) can cover them.
      tsconfig.include = include;
      if (keptExclude.length > 0) tsconfig.exclude = keptExclude;
      else delete tsconfig.exclude;
      vfs.writeJson(`${dir}/tsconfig.json`, tsconfig as JsonValue);
      continue;
    }

    // `tsc -b` emits declarations: tests and scripts get a config of their own.
    const pkg = vfs.readJson<PackageJson>(`${dir}/package.json`);
    const checkTypes = pkg?.scripts?.["check-types"];
    if (!pkg || !checkTypes || checkTypes.includes(TEST_TSCONFIG)) continue;
    vfs.writeJson(`${dir}/${TEST_TSCONFIG}`, {
      extends: "./tsconfig.json",
      compilerOptions: {
        composite: false,
        declaration: false,
        declarationMap: false,
        emitDeclarationOnly: false,
        noEmit: true,
        incremental: true,
        tsBuildInfoFile: `${BUILD_INFO_DIR}/tsconfig.test.tsbuildinfo`,
      },
      include,
      exclude: [...new Set(["node_modules", "dist", ...keptExclude])],
      // `extends` does not carry references. Without them tsc reads other workspace packages
      // from source (and their .tsx imports, compiled without JSX here) instead of the
      // declarations `tsc -b` just built. JSON leaves it out when the package has none.
      references: tsconfig.references,
    });
    pkg.scripts = { ...pkg.scripts, "check-types": `${checkTypes} && tsc -p ${TEST_TSCONFIG}` };
    vfs.writeJson(`${dir}/package.json`, pkg as JsonValue);
  }
}
