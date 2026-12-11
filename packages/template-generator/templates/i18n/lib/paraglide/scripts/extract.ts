/**
 * `i18n:extract`
 *
 * Paraglide message IDs are authored, not extracted: every key in
 * `messages/{sourceLocale}.json` is the message ID. This script therefore
 * never rewrites the source catalog. It keeps the uniform script contract:
 *
 *   1. validates `project.inlang/settings.json`;
 *   2. creates an empty `messages/{locale}.json` for every configured locale
 *      that does not have one yet (add-locales relies on this);
 *   3. prints a JSON summary.
 */

import { access, writeFile } from "node:fs/promises";

import { catalogPath, loadSettings, resolveFromScript } from "../src/catalogs";
import { isMainScript } from "./runtime";

async function exists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

/** Creates an empty catalog when none exists. Returns true when it wrote one. */
async function ensureCatalog(filePath: string): Promise<boolean> {
  if (await exists(filePath)) return false;
  await writeFile(
    filePath,
    `${JSON.stringify({ $schema: "https://inlang.com/schema/inlang-message-format" }, null, 2)}\n`,
    "utf8",
  );
  return true;
}

export async function runExtract(): Promise<number> {
  const packageRoot = resolveFromScript(import.meta.url);
  const settings = await loadSettings(packageRoot);

  // Each locale has its own file, so they can be handled in parallel.
  const results = await Promise.allSettled(
    settings.locales.map((locale) => ensureCatalog(catalogPath(packageRoot, locale))),
  );

  const created: string[] = [];
  const existing: string[] = [];
  for (const [index, result] of results.entries()) {
    // Report the first failure in locale order so the error is deterministic.
    if (result.status === "rejected") throw result.reason;
    const locale = settings.locales[index] as string;
    if (result.value) {
      created.push(locale);
    } else {
      existing.push(locale);
    }
  }

  console.log(
    JSON.stringify(
      {
        library: "paraglide",
        extracted: 0,
        note: "Message IDs are authored in messages/*.json; there is nothing to extract.",
        created,
        existing,
      },
      null,
      2,
    ),
  );

  return 0;
}

if (isMainScript(import.meta.url)) {
  try {
    process.exitCode = await runExtract();
  } catch (error) {
    console.error(`i18n:extract failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
