/**
 * `i18n:export`
 *
 * Writes the normalized catalog consumed by JS tooling (e.g. `i18n:sync-wxt`):
 *
 *   packages/i18n/dist/catalog.json
 *   {
 *     "sourceLocale": "en",
 *     "locales": ["en", "fr"],
 *     "messages": {
 *       "<id>": {
 *         "source": "…",
 *         "context": null,
 *         "translations": { "en": "<ICU>", "fr": "<ICU>" }
 *       }
 *     }
 *   }
 *
 * Message IDs are the Paraglide keys. Every message must stay inside the ICU
 * subset in `src/icu.ts`; anything else fails with the message ID instead of
 * writing a catalog outside the supported subset. A locale without a
 * translation fails the export unless `I18N_EXPORT_ALLOW_MISSING=1` is set,
 * which omits that locale from the message instead.
 */

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import type { LoadedCatalogs } from "../src/catalogs";
import { loadCatalogs, resolveFromScript } from "../src/catalogs";
import type { CatalogMessage } from "../src/complex";
import { catalogMessageToIcu, compareCatalogMessages, parseCatalogMessage } from "../src/complex";
import { isMainScript } from "./runtime";

interface NormalizedMessage {
  readonly context: null;
  readonly source: string;
  readonly translations: Record<string, string>;
}

interface NormalizedCatalog {
  readonly locales: readonly string[];
  readonly messages: Record<string, NormalizedMessage>;
  readonly sourceLocale: string;
}

interface ExportContext {
  readonly allowMissing: boolean;
  readonly catalogs: LoadedCatalogs["catalogs"];
  readonly locales: readonly string[];
  /** Collects `id (locale)` entries left out because they are untranslated. */
  readonly skipped: string[];
  readonly sourceLocale: string;
}

/** Validated ICU translations of one message, keyed by locale. */
function exportTranslations(
  id: string,
  sourceMessage: CatalogMessage,
  context: ExportContext,
): NormalizedMessage["translations"] {
  const translations: NormalizedMessage["translations"] = {};
  for (const locale of context.locales) {
    const translated = context.catalogs.get(locale)?.[id];
    if (translated === undefined || translated === "") {
      if (locale === context.sourceLocale) {
        throw new Error(`cannot export "${id}": the source catalog has no message`);
      }
      if (!context.allowMissing) {
        throw new Error(
          `cannot export "${id}": no ${locale} translation yet (set I18N_EXPORT_ALLOW_MISSING=1 to skip it)`,
        );
      }
      context.skipped.push(`${id} (${locale})`);
      continue;
    }

    const comparison = compareCatalogMessages(sourceMessage, translated);
    if (!comparison.ok) {
      throw new Error(`cannot export "${id}" for ${locale}: ${comparison.error}`);
    }
    translations[locale] = catalogMessageToIcu(translated);
  }
  return translations;
}

function exportMessage(
  id: string,
  sourceMessage: CatalogMessage,
  context: ExportContext,
): NormalizedMessage {
  const parsedSource = parseCatalogMessage(sourceMessage);
  if (!parsedSource.ok) {
    throw new Error(`cannot export "${id}": ${parsedSource.error}`);
  }
  return {
    source: catalogMessageToIcu(sourceMessage),
    context: null,
    translations: exportTranslations(id, sourceMessage, context),
  };
}

function warnSkipped(skipped: readonly string[]): void {
  if (skipped.length === 0) {
    return;
  }
  console.warn(`i18n:export skipped ${skipped.length} untranslated message(s):`);
  for (const entry of skipped) {
    console.warn(`  - ${entry}`);
  }
}

export async function runExport(): Promise<number> {
  const packageRoot = resolveFromScript(import.meta.url);
  const allowMissing = process.env.I18N_EXPORT_ALLOW_MISSING === "1";

  try {
    const { sourceLocale, locales, source, catalogs } = await loadCatalogs(packageRoot);
    const messages: Record<string, NormalizedMessage> = {};
    const skipped: string[] = [];
    const context: ExportContext = {
      allowMissing,
      catalogs,
      locales,
      skipped,
      sourceLocale,
    };

    for (const id of Object.keys(source).sort()) {
      const sourceMessage = source[id];
      if (sourceMessage === undefined) {
        continue;
      }
      messages[id] = exportMessage(id, sourceMessage, context);
    }

    const catalog: NormalizedCatalog = { sourceLocale, locales, messages };
    const outputDirectory = path.join(packageRoot, "dist");
    const outputPath = path.join(outputDirectory, "catalog.json");

    await mkdir(outputDirectory, { recursive: true });
    await writeFile(outputPath, `${JSON.stringify(catalog, null, 2)}\n`, "utf8");

    warnSkipped(skipped);

    console.log(
      JSON.stringify(
        {
          library: "paraglide",
          output: path.relative(packageRoot, outputPath),
          sourceLocale,
          locales,
          messages: Object.keys(messages).length,
          skipped: skipped.length,
        },
        null,
        2,
      ),
    );

    return 0;
  } catch (error) {
    console.error(`i18n:export failed: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

if (isMainScript(import.meta.url)) {
  process.exitCode = await runExport();
}
