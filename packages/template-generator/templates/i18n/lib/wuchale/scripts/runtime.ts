/**
 * Runtime helpers shared by the `i18n:*` scripts (identical copy in every i18n library). They behave the same under
 * Bun, `tsx` (pnpm/npm) and plain Node, so the scripts never depend on the
 * package manager that installed them.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

/**
 * Whether the module at `scriptUrl` is the script that was started
 * (`import.meta.main`, which Node only has from 24.2 on).
 */
export function isMainScript(scriptUrl: string): boolean {
  const [, entry] = process.argv;
  return entry !== undefined && pathToFileURL(path.resolve(entry)).href === scriptUrl;
}

interface PackageManifest {
  readonly bin?: string | Readonly<Record<string, string>>;
}

/**
 * Finds the JavaScript file behind the `bin` entry of an installed package, walking up the
 * `node_modules` directories from `fromDirectory`. `node_modules/.bin` holds shell shims under
 * pnpm, which the runtime cannot execute as JavaScript, so the package's own manifest is read.
 */
export function resolvePackageBin(
  fromDirectory: string,
  packageName: string,
  binName: string,
): string | undefined {
  let directory = fromDirectory;
  let previous: string | undefined;
  // Walks up until `path.dirname` stops changing the path, at the filesystem root.
  while (directory !== previous) {
    const packageDirectory = path.join(directory, "node_modules", packageName);
    const manifestPath = path.join(packageDirectory, "package.json");
    if (existsSync(manifestPath)) {
      const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as PackageManifest;
      // `bin` is either one path (named after the package) or a map of bin names to paths.
      const bin = manifest.bin instanceof Object ? manifest.bin[binName] : manifest.bin;
      return bin === undefined ? undefined : path.join(packageDirectory, bin);
    }
    previous = directory;
    directory = path.dirname(directory);
  }
  return undefined;
}

/**
 * Runs an installed package's CLI with the current runtime (Bun or Node) and returns its exit
 * code. No package-manager shim or registry lookup is involved.
 */
export function runPackageBin(options: {
  readonly cwd: string;
  readonly packageName: string;
  readonly binName: string;
  readonly args: readonly string[];
}): number {
  const bin = resolvePackageBin(options.cwd, options.packageName, options.binName);
  if (bin === undefined) {
    console.error(
      `${options.packageName} is not installed. Run your package manager's install first.`,
    );
    return 1;
  }
  const result = spawnSync(process.execPath, [bin, ...options.args], {
    cwd: options.cwd,
    stdio: "inherit",
  });
  if (result.error) {
    console.error(`Failed to run ${options.binName}: ${result.error.message}`);
    return 1;
  }
  return result.status ?? 1;
}
