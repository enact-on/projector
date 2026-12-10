/**
 * Runs the local `@lingui/cli` for the commands it owns (`extract`, `compile`,
 * `check`). Spawning the CLI keeps its catalog semantics authoritative instead
 * of re-implementing them; `pending`/`apply` still run in-process against the
 * PO files so the JSON contract stays library-independent.
 *
 * The CLI spawns its subcommands through `process.argv[0]`, which breaks under
 * `bun x` (the child inherits `bun x` as `execArgv` and exits silently), and
 * `node_modules/.bin/lingui` is a shell shim under pnpm. The scripts therefore
 * run the CLI's own bin file with the current runtime.
 */
import { packageRoot } from "./catalogs";
import { runPackageBin } from "./runtime";

export function runLinguiCli(args: string[]): number {
  return runPackageBin({ cwd: packageRoot, packageName: "@lingui/cli", binName: "lingui", args });
}
