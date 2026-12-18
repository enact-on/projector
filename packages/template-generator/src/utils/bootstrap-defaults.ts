/**
 * The local `.env` defaults embedded in `scripts/bootstrap.ts`. `create` writes them from the
 * generated apps; `generate app` adds the new app's (and any existing app whose `.env` it
 * changed) so the script fills every app.
 */
export const BOOTSTRAP_FILE = "scripts/bootstrap.ts";
export const BOOTSTRAP_DEFAULTS_MARKER = "__LOCAL_DEFAULTS__";

export type BootstrapDefaults = Map<string, Map<string, string>>;

const DEFAULTS_DECLARATION = "const LOCAL_DEFAULTS: Defaults = ";
const ENV_LINE = /^([A-Z][A-Z0-9_]*)=(.+)$/u;
const APP_ENV_FILE = /^(apps\/[^/]+)\/\.env$/u;
// Generated per clone by the script, never copied from the generated project.
const SECRET_KEYS = new Set(["BETTER_AUTH_SECRET"]);

/** The app directory of an `apps/<name>/.env` path. */
export function appOfEnvFile(path: string): string | undefined {
  return APP_ENV_FILE.exec(path)?.[1];
}

/** Non-empty values of a `.env` file, without generated secrets. */
export function localEnvValues(content: string): Map<string, string> {
  const values = new Map<string, string>();
  for (const line of content.split(/\r?\n/u)) {
    const entry = ENV_LINE.exec(line);
    if (entry && !SECRET_KEYS.has(entry[1]!)) values.set(entry[1]!, entry[2]!);
  }
  // Beside an owner URL, DATABASE_URL is the app's own login, with a password made per clone.
  if (values.has("DATABASE_OWNER_URL")) values.delete("DATABASE_URL");
  return values;
}

export function serializeBootstrapDefaults(defaults: BootstrapDefaults): string {
  const apps = [...defaults.keys()].sort();
  if (apps.length === 0) return "{}";
  const lines = ["{"];
  for (const app of apps) {
    lines.push(`  ${JSON.stringify(app)}: {`);
    for (const [key, value] of defaults.get(app)!) {
      lines.push(`    ${key}: ${JSON.stringify(value)},`);
    }
    lines.push("  },");
  }
  lines.push("}");
  return lines.join("\n");
}

/** End index (exclusive) of the object literal starting at `start`, skipping string contents. */
function objectEnd(source: string, start: number): number | undefined {
  let depth = 0;
  let quote: string | undefined;
  for (let index = start; index < source.length; index++) {
    const char = source[index];
    if (quote) {
      if (char === "\\") index++;
      else if (char === quote) quote = undefined;
    } else if (char === '"' || char === "'") quote = char;
    else if (char === "{") depth++;
    else if (char === "}" && --depth === 0) return index + 1;
  }
  return undefined;
}

/**
 * JSON for an object literal of string values as a formatter may leave it: bare or quoted keys,
 * single or double quotes, trailing commas. Only text outside string literals is rewritten.
 */
function objectLiteralToJson(source: string): string {
  let json = "";
  let index = 0;
  while (index < source.length) {
    const char = source[index]!;
    if (char === '"' || char === "'") {
      let value = "";
      index++;
      while (index < source.length && source[index] !== char) {
        if (source[index] === "\\") {
          value += source.slice(index, index + 2);
          index += 2;
        } else value += source[index++];
      }
      index++;
      json += char === '"' ? `"${value}"` : JSON.stringify(value.replaceAll("\\'", "'"));
      continue;
    }
    const key = /^[A-Za-z_][A-Za-z0-9_]*/u.exec(source.slice(index))?.[0];
    if (key) {
      json += JSON.stringify(key);
      index += key.length;
      continue;
    }
    if (char === "," && /^,\s*\}/u.test(source.slice(index))) {
      index++;
      continue;
    }
    json += char;
    index++;
  }
  return json;
}

/**
 * Adds or replaces the defaults of the apps whose `.env` is given. Returns the updated script,
 * or undefined when it has no defaults block (removed or rewritten by hand) or nothing changes.
 */
export function updateBootstrapDefaults(
  script: string,
  envFiles: Iterable<[path: string, content: string]>,
): string | undefined {
  const declaration = script.indexOf(DEFAULTS_DECLARATION);
  if (declaration === -1) return undefined;
  const start = declaration + DEFAULTS_DECLARATION.length;
  const end = script[start] === "{" ? objectEnd(script, start) : undefined;
  if (end === undefined) return undefined;

  const json = objectLiteralToJson(script.slice(start, end));
  let parsed: Record<string, Record<string, string>>;
  try {
    parsed = JSON.parse(json);
  } catch {
    return undefined;
  }
  const defaults: BootstrapDefaults = new Map(
    Object.entries(parsed).map(([app, values]) => [app, new Map(Object.entries(values))]),
  );
  for (const [path, content] of envFiles) {
    const app = appOfEnvFile(path);
    if (app) defaults.set(app, localEnvValues(content));
  }
  const updated = `${script.slice(0, start)}${serializeBootstrapDefaults(defaults)}${script.slice(end)}`;
  return updated === script ? undefined : updated;
}
