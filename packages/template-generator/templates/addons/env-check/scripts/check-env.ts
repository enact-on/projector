// Lints each app's dotenv files against its spec in `src/env.schema.ts`.
//
//   env:check            .env.example sync, dotenv formatting, and the values in .env/.env.local
//   env:check:examples   only .env.example sync and formatting (git hooks and CI, where .env is absent)
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

type Issue = { file: string; line?: number; message: string };
type SafeParse = (values: Record<string, string>) => {
  success: boolean;
  error?: { issues: { path: PropertyKey[]; message: string }[] };
};
type EnvSpec = {
  envSchema: { safeParse: SafeParse };
  envKeys: readonly string[];
  publicEnvKeys: readonly string[];
};

const APPS = ["apps/web", "apps/server", "apps/native"];
const KEY_PATTERN = /^[A-Z][A-Z0-9_]*$/;
const root = resolve(import.meta.dirname, "..");
const examplesOnly = process.argv.includes("--examples");
const issues: Issue[] = [];

function report(file: string, message: string, line?: number) {
  issues.push({ file, line, message });
}

/** Parses KEY=value lines and reports formatting problems along the way. */
function parseDotenv(file: string): Map<string, string> {
  const values = new Map<string, string>();
  const lines = readFileSync(join(root, file), "utf8").split(/\r?\n/);
  lines.forEach((raw, index) => {
    const line = index + 1;
    const trimmed = raw.trim();
    if (trimmed === "" || trimmed.startsWith("#")) return;
    if (/\s$/.test(raw)) report(file, "Remove the trailing whitespace.", line);
    const separator = raw.indexOf("=");
    if (separator === -1) {
      report(file, `Expected KEY=value, found "${trimmed}".`, line);
      return;
    }
    const rawKey = raw.slice(0, separator);
    const key = rawKey.replace(/^export\s+/, "").trim();
    let value = raw.slice(separator + 1);
    if (/\s$/.test(rawKey) || /^\s/.test(value)) {
      report(file, `Remove the spaces around "=" in ${key}.`, line);
      value = value.trimStart();
    }
    if (!KEY_PATTERN.test(key)) {
      report(file, `"${key}" must be UPPER_SNAKE_CASE.`, line);
      return;
    }
    if (values.has(key)) report(file, `${key} is defined more than once.`, line);
    const quote = value[0];
    if (quote === '"' || quote === "'") {
      const end = value.indexOf(quote, 1);
      if (end === -1) report(file, `Close the ${quote} quote in ${key}.`, line);
      value = end === -1 ? value.slice(1) : value.slice(1, end);
    } else {
      value = value.replace(/\s+#.*$/, "").trim();
      if (/\s/.test(value)) report(file, `Quote the value of ${key}: it contains spaces.`, line);
    }
    values.set(key, value);
  });
  return values;
}

async function checkApp(app: string) {
  const specFile = `${app}/src/env.schema.ts`;
  if (!existsSync(join(root, specFile))) return;
  const { envSchema, envKeys, publicEnvKeys } = (await import(
    pathToFileURL(join(root, specFile)).href
  )) as EnvSpec;
  const declared = new Set(envKeys);
  const isPublic = (key: string) => publicEnvKeys.includes(key);

  const exampleFile = `${app}/.env.example`;
  if (!existsSync(join(root, exampleFile))) {
    report(exampleFile, `Missing. List every variable from ${specFile} with an empty value.`);
  } else {
    const example = parseDotenv(exampleFile);
    for (const key of declared) {
      if (!example.has(key)) report(exampleFile, `Add ${key}= (it is declared in ${specFile}).`);
    }
    for (const [key, value] of example) {
      if (!declared.has(key)) report(exampleFile, `${key} is not declared in ${specFile}.`);
      else if (value && !isPublic(key)) {
        report(exampleFile, `Leave ${key} empty: .env.example is committed, so keep secrets out.`);
      }
    }
  }

  if (examplesOnly) return;

  const merged = new Map<string, string>();
  let found = false;
  for (const name of [".env", ".env.local"]) {
    const file = `${app}/${name}`;
    if (!existsSync(join(root, file))) continue;
    found = true;
    for (const [key, value] of parseDotenv(file)) {
      if (!declared.has(key)) report(file, `${key} is not declared in ${specFile}.`);
      merged.set(key, value);
    }
  }
  if (!found) {
    report(`${app}/.env`, "Missing. Copy .env.example to .env and fill in the values.");
    return;
  }

  // Empty values count as unset, so required variables report as missing.
  const input = Object.fromEntries([...merged].filter(([, value]) => value !== ""));
  const result = envSchema.safeParse(input);
  for (const issue of result.error?.issues ?? []) {
    const key = String(issue.path[0] ?? "");
    const message = input[key] === undefined ? `${key} is required.` : `${key}: ${issue.message}`;
    report(`${app}/.env`, message);
  }
}

for (const app of APPS) await checkApp(app);

if (issues.length) {
  console.error(`env:check found ${issues.length} problem${issues.length === 1 ? "" : "s"}:\n`);
  for (const { file, line, message } of issues) {
    console.error(`  ${file}${line ? `:${line}` : ""}  ${message}`);
  }
  process.exit(1);
}
console.log(`env:check passed${examplesOnly ? " (.env.example and formatting only)" : ""}.`);
