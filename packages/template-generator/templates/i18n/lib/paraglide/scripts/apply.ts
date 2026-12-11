/**
 * `i18n:apply <file>`
 *
 * Writes translated messages into the catalogs after validating them against
 * the source catalog:
 *
 *   {
 *     "items": [
 *       { "id": "i18n_demo_heading", "locale": "fr", "translation": "..." }
 *     ]
 *   }
 *
 * Each item must reference an existing source message ID and keep the source's
 * placeholders and ICU argument sets. Invalid items are rejected individually;
 * valid items are still written. The process exits non-zero when anything was
 * rejected.
 */

import {
  catalogPath,
  loadCatalogs,
  readCatalog,
  readJsonFile,
  resolveFromScript,
  writeCatalog,
} from "../src/catalogs";
import type { CatalogMessage } from "../src/complex";
import { buildComplexMessage, compareCatalogMessages, isComplexMessage } from "../src/complex";
import { isMainScript } from "./runtime";

/** An item as read from the apply file: any field may be missing. */
interface ApplyItem {
  readonly id?: string;
  readonly locale?: string;
  readonly translation?: string;
  readonly translations?: readonly string[];
}

interface RejectedItem {
  readonly id: string;
  readonly locale: string;
  readonly reason: string;
}

interface Catalogs {
  readonly locales: readonly string[];
  readonly source: Record<string, CatalogMessage | undefined>;
  readonly sourceLocale: string;
}

type Resolution =
  | { ok: true; id: string; locale: string; target: CatalogMessage }
  | { ok: false; reason: string };

/** The translation to write for one item, or why it is rejected. */
function resolveTranslation(rawItem: ApplyItem | null | undefined, catalogs: Catalogs): Resolution {
  const id = rawItem?.id;
  const locale = rawItem?.locale;
  if (!(id && locale)) {
    return { ok: false, reason: "items need a non-empty id and locale" };
  }
  if (!catalogs.locales.includes(locale)) {
    return {
      ok: false,
      reason: `"${locale}" is not one of the configured locales`,
    };
  }
  if (locale === catalogs.sourceLocale) {
    return {
      ok: false,
      reason: "the source locale is edited in the catalogs directly",
    };
  }
  const sourceMessage = catalogs.source[id];
  if (sourceMessage === undefined) {
    return { ok: false, reason: "the message ID is not in the source catalog" };
  }
  const target = buildTarget(sourceMessage, locale, rawItem);
  if (!target.ok) {
    return target;
  }
  const comparison = compareCatalogMessages(sourceMessage, target.value);
  if (!comparison.ok) {
    return { ok: false, reason: comparison.error };
  }
  return { ok: true, id, locale, target: target.value };
}

function buildTarget(
  sourceMessage: CatalogMessage,
  locale: string,
  item: ApplyItem,
): { ok: true; value: CatalogMessage } | { ok: false; reason: string } {
  if (isComplexMessage(sourceMessage)) {
    const { translations } = item;
    if (!(Array.isArray(translations) && translations.length > 0)) {
      return {
        ok: false,
        reason: "a plural item needs one `translations` entry per plural form",
      };
    }
    return {
      ok: true,
      value: buildComplexMessage(sourceMessage, locale, translations),
    };
  }
  const { translation } = item;
  if (!translation) {
    return {
      ok: false,
      reason: "the item needs a non-empty `translation` string",
    };
  }
  return { ok: true, value: translation };
}

export async function runApply(argv: readonly string[] = process.argv.slice(2)): Promise<number> {
  const [file] = argv;
  if (!file) {
    console.error("Usage: i18n:apply <file>");
    return 1;
  }

  let payload: { items?: (ApplyItem | null)[] };
  try {
    payload = (await readJsonFile(file)) as { items?: (ApplyItem | null)[] };
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }

  const { items } = payload;
  if (!Array.isArray(items) || items.length === 0) {
    console.error("The apply file must contain a non-empty `items` array.");
    return 1;
  }

  const packageRoot = resolveFromScript(import.meta.url);
  const catalogs = await loadCatalogs(packageRoot);

  const pending = new Map<string, Map<string, CatalogMessage>>();
  const rejected: RejectedItem[] = [];
  let applied = 0;

  for (const item of items) {
    const result = resolveTranslation(item, catalogs);
    if (!result.ok) {
      rejected.push({
        id: item?.id ?? "?",
        locale: item?.locale ?? "?",
        reason: result.reason,
      });
      continue;
    }
    const updates = pending.get(result.locale) ?? new Map<string, CatalogMessage>();
    updates.set(result.id, result.target);
    pending.set(result.locale, updates);
    applied += 1;
  }

  // One catalog file per locale, so the writes can run in parallel.
  await Promise.all(
    [...pending].map(async ([locale, updates]) => {
      const filePath = catalogPath(packageRoot, locale);
      const catalog = await readCatalog(filePath);
      for (const [id, translation] of updates) {
        catalog[id] = translation;
      }
      await writeCatalog(filePath, catalog);
    }),
  );

  console.log(JSON.stringify({ library: "paraglide", applied, rejected }, null, 2));
  return rejected.length === 0 ? 0 : 1;
}

if (isMainScript(import.meta.url)) {
  try {
    process.exitCode = await runApply();
  } catch (error) {
    console.error(`i18n:apply failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
