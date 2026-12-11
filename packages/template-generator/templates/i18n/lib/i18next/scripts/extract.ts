/**
 * `i18n:extract` — runs the i18next-cli extractor over the app sources and
 * updates `locales/<locale>/common.json` with natural-language keys.
 *
 * The extractor walks `apps/**` and `packages/**` from `i18next.config.ts`;
 * extra arguments are forwarded (`--watch`, `--ci`, …).
 */

import { packageRoot } from "./lib/catalogs";
import { runPackageBin } from "./runtime";

const exitCode = runPackageBin({
  cwd: packageRoot(),
  packageName: "i18next-cli",
  binName: "i18next-cli",
  args: ["extract", ...process.argv.slice(2)],
});
if (exitCode !== 0) process.exit(exitCode);
