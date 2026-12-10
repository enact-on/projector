// Lints each app's dotenv files against its spec in `src/env.schema.ts`.
//
//   env:check            .env.example sync, dotenv formatting, and the values in .env/.env.local
//   env:check:examples   only .env.example sync and formatting (git hooks and CI, where .env is absent)
//
// Both also check that turbo.json lists every declared variable: Turborepo's strict env mode
// hides unlisted variables from tasks, so a build silently runs without them.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

interface Issue {
  file: string;
  line?: number;
  message: string;
}

type SafeParse = (values: Record<string, string>) => {
  success: boolean;
  error?: { issues: { path: PropertyKey[]; message: string }[] };
};

interface EnvSpec {
  envSchema: { safeParse: SafeParse };
  envKeys: readonly string[];
  publicEnvKeys: readonly string[];
}

const root = resolve(import.meta.dirname, "..");
// Every app with an env spec, including apps added with `generate app`.
const APPS = existsSync(join(root, "apps"))
  ? readdirSync(join(root, "apps"), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => `apps/${entry.name}`)
      .sort()
  : [];
const KEY_PATTERN = /^[A-Z][A-Z0-9_]*$/u;
const LINE_BREAK = /\r?\n/u;
const TRAILING_SPACE = /\s$/u;
const LEADING_SPACE = /^\s/u;
const EXPORT_PREFIX = /^export\s+/u;
const INLINE_COMMENT = /\s+#.*$/u;
const WHITESPACE = /\s/u;

// Variables turbo.json may list that no app spec declares: set by Node, CI and Vercel.
const PLATFORM_KEYS = new Set([
  "CI",
  "NODE_ENV",
  "VERCEL",
  "VERCEL_ENV",
  "VERCEL_PROJECT_PRODUCTION_URL",
  "VERCEL_URL",
]);

const examplesOnly = process.argv.includes("--examples");
const issues: Issue[] = [];

function report(file: string, message: string, line?: number) {
  issues.push({ file, line, message });
}

/** Strips quotes or an inline comment from a value, reporting what is malformed. */
function readValue(file: string, key: string, value: string, line: number): string {
  const [quote] = value;
  if (quote === '"' || quote === "'") {
    const end = value.indexOf(quote, 1);
    if (end === -1) {
      report(file, `Close the ${quote} quote in ${key}.`, line);
      return value.slice(1);
    }
    return value.slice(1, end);
  }
  const unquoted = value.replace(INLINE_COMMENT, "").trim();
  if (WHITESPACE.test(unquoted)) {
    report(file, `Quote the value of ${key}: it contains spaces.`, line);
  }
  return unquoted;
}

/** Parses one KEY=value line, or returns undefined for blank lines, comments and bad keys. */
function parseLine(file: string, raw: string, line: number): [string, string] | undefined {
  const trimmed = raw.trim();
  if (trimmed === "" || trimmed.startsWith("#")) return undefined;
  if (TRAILING_SPACE.test(raw)) report(file, "Remove the trailing whitespace.", line);
  const separator = raw.indexOf("=");
  if (separator === -1) {
    report(file, `Expected KEY=value, found "${trimmed}".`, line);
    return undefined;
  }
  const rawKey = raw.slice(0, separator);
  const key = rawKey.replace(EXPORT_PREFIX, "").trim();
  let value = raw.slice(separator + 1);
  if (TRAILING_SPACE.test(rawKey) || LEADING_SPACE.test(value)) {
    report(file, `Remove the spaces around "=" in ${key}.`, line);
    value = value.trimStart();
  }
  if (!KEY_PATTERN.test(key)) {
    report(file, `"${key}" must be UPPER_SNAKE_CASE.`, line);
    return undefined;
  }
  return [key, readValue(file, key, value, line)];
}

/** Parses KEY=value lines and reports formatting problems along the way. */
function parseDotenv(file: string): Map<string, string> {
  const values = new Map<string, string>();
  const lines = readFileSync(join(root, file), "utf8").split(LINE_BREAK);
  for (const [index, raw] of lines.entries()) {
    const entry = parseLine(file, raw, index + 1);
    if (!entry) continue;
    const [key, value] = entry;
    if (values.has(key)) report(file, `${key} is defined more than once.`, index + 1);
    values.set(key, value);
  }
  return values;
}

/** .env.example lists every declared variable, and only public ones may have values. */
function checkExample(app: string, specFile: string, spec: EnvSpec) {
  const exampleFile = `${app}/.env.example`;
  if (!existsSync(join(root, exampleFile))) {
    report(exampleFile, `Missing. List every variable from ${specFile} with an empty value.`);
    return;
  }
  const declared = new Set(spec.envKeys);
  const example = parseDotenv(exampleFile);
  for (const key of declared) {
    if (!example.has(key)) report(exampleFile, `Add ${key}= (it is declared in ${specFile}).`);
  }
  for (const [key, value] of example) {
    if (!declared.has(key)) {
      report(exampleFile, `${key} is not declared in ${specFile}.`);
    } else if (value && !spec.publicEnvKeys.includes(key)) {
      report(exampleFile, `Leave ${key} empty: .env.example is committed, so keep secrets out.`);
    }
  }
}

/** .env and .env.local only declare known variables, and together they satisfy the spec. */
function checkValues(app: string, specFile: string, spec: EnvSpec) {
  const declared = new Set(spec.envKeys);
  const files = [".env", ".env.local"]
    .map((name) => `${app}/${name}`)
    .filter((file) => existsSync(join(root, file)));
  if (files.length === 0) {
    report(`${app}/.env`, "Missing. Copy .env.example to .env and fill in the values.");
    return;
  }

  const merged = new Map<string, string>();
  for (const file of files) {
    for (const [key, value] of parseDotenv(file)) {
      if (!declared.has(key)) report(file, `${key} is not declared in ${specFile}.`);
      merged.set(key, value);
    }
  }

  // Empty values count as unset, so required variables report as missing.
  const input = Object.fromEntries([...merged].filter(([, value]) => value !== ""));
  const result = spec.envSchema.safeParse(input);
  for (const issue of result.error?.issues ?? []) {
    const key = String(issue.path[0] ?? "");
    const message = input[key] === undefined ? `${key} is required.` : `${key}: ${issue.message}`;
    report(`${app}/.env`, message);
  }
}

interface TurboConfig {
  envMode?: string;
  globalEnv?: string[];
  tasks?: Record<string, { env?: string[] }>;
}

/** turbo.json lists every declared variable, and no variable that nothing declares. */
function checkTurbo(declared: Map<string, string>) {
  const turboFile = "turbo.json";
  if (!existsSync(join(root, turboFile))) return;
  const turbo = JSON.parse(readFileSync(join(root, turboFile), "utf8")) as TurboConfig;
  // Loose mode passes every variable through, so nothing can go missing.
  if (turbo.envMode === "loose") return;
  const globalEnv = turbo.globalEnv ?? [];
  const listed = [...globalEnv, ...Object.values(turbo.tasks ?? {}).flatMap((t) => t.env ?? [])];
  const covers = (entry: string, key: string) =>
    entry.endsWith("*") ? key.startsWith(entry.slice(0, -1)) : entry === key;
  for (const [key, specFile] of declared) {
    if (!listed.some((entry) => covers(entry, key))) {
      report(turboFile, `Add ${key} to globalEnv (it is declared in ${specFile}).`);
    }
  }
  for (const entry of globalEnv) {
    if (entry.startsWith("!") || PLATFORM_KEYS.has(entry)) continue;
    if (![...declared.keys()].some((key) => covers(entry, key))) {
      report(turboFile, `${entry} is in globalEnv but no app's env.schema.ts declares it.`);
    }
  }
}

async function checkApp(app: string): Promise<[string, string][]> {
  const specFile = `${app}/src/env.schema.ts`;
  if (!existsSync(join(root, specFile))) return [];
  const spec = (await import(pathToFileURL(join(root, specFile)).href)) as EnvSpec;
  checkExample(app, specFile, spec);
  if (!examplesOnly) checkValues(app, specFile, spec);
  return spec.envKeys.map((key) => [key, specFile]);
}

checkTurbo(new Map((await Promise.all(APPS.map(checkApp))).flat()));

if (issues.length > 0) {
  // Apps are checked concurrently. Sorting by file keeps the output stable, and the sort is
  // stable, so each file's issues stay in line order.
  issues.sort((a, b) => a.file.localeCompare(b.file));
  console.error(`env:check found ${issues.length} problem${issues.length === 1 ? "" : "s"}:\n`);
  for (const { file, line, message } of issues) {
    console.error(`  ${file}${line ? `:${line}` : ""}  ${message}`);
  }
  process.exit(1);
}
console.log(`env:check passed${examplesOnly ? " (.env.example and formatting only)" : ""}.`);
