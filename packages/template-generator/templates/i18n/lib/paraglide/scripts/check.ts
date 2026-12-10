/**
 * `i18n:check`
 *
 * Fails when a catalog is missing, invalid, or has untranslated messages:
 *
 *   - every message must stay inside the ICU subset in `src/icu.ts`;
 *   - every translation must keep the source placeholders and argument sets;
 *   - every source message needs an entry in each target catalog unless
 *     `I18N_CHECK_ALLOW_MISSING=1` relaxes missing entries for development.
 *
 * Prints a JSON report and exits 1 when the check fails.
 */

import { access } from "node:fs/promises";

import type { Catalog } from "../src/catalogs";
import { catalogPath, loadSettings, readCatalog, resolveFromScript } from "../src/catalogs";
import { compareCatalogMessages, parseCatalogMessage } from "../src/complex";
import { isMainScript } from "./runtime";

interface Problem {
  readonly id: string;
  readonly kind: "catalog" | "missing" | "invalid" | "unknown";
  readonly locale: string;
  readonly reason: string;
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

type LocaleLoad =
  | { readonly locale: string; readonly catalog: Catalog }
  | { readonly locale: string; readonly problem: Problem };

async function loadLocale(packageRoot: string, locale: string): Promise<LocaleLoad> {
  const filePath = catalogPath(packageRoot, locale);
  if (!(await exists(filePath))) {
    return {
      locale,
      problem: {
        locale,
        id: "*",
        kind: "catalog",
        reason: `messages/${locale}.json is missing; run \`i18n:extract\``,
      },
    };
  }
  try {
    return { locale, catalog: await readCatalog(filePath) };
  } catch (error) {
    return {
      locale,
      problem: {
        locale,
        id: "*",
        kind: "catalog",
        reason: error instanceof Error ? error.message : String(error),
      },
    };
  }
}

// Loads every locale in parallel; results keep the configured locale order.
async function loadLocaleCatalogs(
  packageRoot: string,
  locales: readonly string[],
  problems: Problem[],
): Promise<Map<string, Catalog>> {
  const loads = await Promise.all(locales.map((locale) => loadLocale(packageRoot, locale)));
  const catalogs = new Map<string, Catalog>();
  for (const load of loads) {
    if ("catalog" in load) {
      catalogs.set(load.locale, load.catalog);
    } else {
      problems.push(load.problem);
    }
  }
  return catalogs;
}

function checkSourceMessages(baseLocale: string, source: Catalog, problems: Problem[]): void {
  for (const [id, message] of Object.entries(source)) {
    const parsed = parseCatalogMessage(message);
    if (!parsed.ok) {
      problems.push({
        locale: baseLocale,
        id,
        kind: "invalid",
        reason: parsed.error,
      });
    }
  }
}

function checkTranslations(
  locale: string,
  source: Catalog,
  catalog: Catalog,
  problems: Problem[],
): void {
  for (const [id, sourceMessage] of Object.entries(source)) {
    const translation = catalog[id];
    if (translation === undefined || translation === "") {
      problems.push({
        locale,
        id,
        kind: "missing",
        reason: translation === undefined ? "no translation yet" : "translation is empty",
      });
      continue;
    }

    const comparison = compareCatalogMessages(sourceMessage, translation);
    if (!comparison.ok) {
      problems.push({
        locale,
        id,
        kind: "invalid",
        reason: comparison.error,
      });
    }
  }
}

function checkUnknownIds(
  locale: string,
  source: Catalog,
  catalog: Catalog,
  problems: Problem[],
): void {
  for (const id of Object.keys(catalog)) {
    if (source[id] === undefined) {
      problems.push({
        locale,
        id,
        kind: "unknown",
        reason: "the message ID is not in the source catalog",
      });
    }
  }
}

export async function runCheck(): Promise<number> {
  const packageRoot = resolveFromScript(import.meta.url);
  const allowMissing = process.env.I18N_CHECK_ALLOW_MISSING === "1";
  const settings = await loadSettings(packageRoot);
  const problems: Problem[] = [];

  const catalogs = await loadLocaleCatalogs(packageRoot, settings.locales, problems);

  const source = catalogs.get(settings.baseLocale) ?? {};
  checkSourceMessages(settings.baseLocale, source, problems);

  for (const locale of settings.locales) {
    if (locale === settings.baseLocale) {
      continue;
    }
    const catalog = catalogs.get(locale);
    if (!catalog) {
      continue;
    }
    checkTranslations(locale, source, catalog, problems);
    checkUnknownIds(locale, source, catalog, problems);
  }

  const blocking = problems.filter((problem) => problem.kind !== "missing" || !allowMissing);

  console.log(
    JSON.stringify(
      {
        library: "paraglide",
        ok: blocking.length === 0,
        allowMissing,
        problems,
      },
      null,
      2,
    ),
  );

  return blocking.length === 0 ? 0 : 1;
}

if (isMainScript(import.meta.url)) {
  try {
    process.exitCode = await runCheck();
  } catch (error) {
    console.error(`i18n:check failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
