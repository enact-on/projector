import type { ProjectConfig } from "@better-t-stack/types";

import type { VirtualFileSystem } from "../core/virtual-fs";
import { addPackageDependency } from "../utils/add-deps";
import { getOptionalAuthEnvKeys } from "./auth-env";
import { isOptionalTelemetryEnvKey, zodTypeFor } from "./env-check";
import { getProductionOnlyEnvKeys } from "./production-env";

/**
 * Writes an app's public env module (`src/env.ts`; `env.public.ts` on Cloudflare,
 * `env.generated.ts` in SvelteKit) for projects without varlock. It reads each public variable
 * by name, so bundlers that inline only literal reads (Next.js `process.env.NEXT_PUBLIC_*`,
 * Vite `import.meta.env.VITE_*`, Expo `process.env.EXPO_PUBLIC_*`) still see every read, and
 * validates them with Zod against the same types the env-check spec uses. App code reads
 * variables only through `ENV`.
 */
export function writeDefaultPublicEnv(
  vfs: VirtualFileSystem,
  app: string,
  keys: Set<string>,
  config: ProjectConfig,
): void {
  if (app === "apps/server") return;

  const native = app === "apps/native";
  const next = !native && config.frontend.includes("next");
  const svelte = !native && config.frontend.includes("svelte");
  const nuxt = !native && config.frontend.includes("nuxt");
  const astro = !native && config.frontend.includes("astro");
  const prefix = native
    ? "EXPO_PUBLIC_"
    : next
      ? "NEXT_PUBLIC_"
      : svelte || astro
        ? "PUBLIC_"
        : nuxt
          ? "NUXT_PUBLIC_"
          : "VITE_";
  const publicKeys = [...keys].filter((key) => key.startsWith(prefix));
  const extension =
    !native && config.webDeploy === "cloudflare" ? ".public" : svelte ? ".generated" : "";
  const path = `${app}/src/env${extension}.ts`;

  // Next.js sets NODE_ENV; reading it here keeps process.env out of app code. Where nothing
  // sets it, the app behaves as production.
  const fields: Array<[string, string]> = next
    ? [["NODE_ENV", 'z.enum(["development", "production", "test"]).default("production")']]
    : [];
  for (const key of publicKeys) fields.push([key, zodTypeFor(key, config)]);
  if (!fields.length) {
    vfs.writeFile(path, "export const ENV = {};\n");
    return;
  }

  const read = (key: string) => {
    if (svelte) return key;
    if (nuxt) {
      const name = key
        .slice(prefix.length)
        .toLowerCase()
        .replace(/_([a-z])/g, (_, c) => c.toUpperCase());
      return `config.${name}`;
    }
    return native || next ? `process.env.${key}` : `import.meta.env.${key}`;
  };
  // An empty value in .env means unset, as it does with varlock.
  const value = (key: string) => (key === "NODE_ENV" ? read(key) : `${read(key)} || undefined`);
  const parseLines = (indent: string) => [
    `${indent}const result = schema.safeParse({`,
    ...fields.map(([key]) => `${indent}  ${key}: ${value(key)},`),
    `${indent}});`,
    `${indent}if (!result.success) {`,
    `${indent}  throw new Error(`,
    `${indent}    \`Invalid environment variables. Set them in this app's .env (see .env.example):\\n\${z.prettifyError(result.error)}\`,`,
    `${indent}  );`,
    `${indent}}`,
  ];

  const lines: string[] = [];
  if (svelte) lines.push(`import { ${publicKeys.join(", ")} } from "$app/env/public";`);
  if (nuxt) lines.push('import { useRuntimeConfig } from "#imports";');
  lines.push(
    'import z from "zod";',
    "",
    "const schema = z.object({",
    ...fields.map(([key, type]) => `  ${key}: ${type},`),
    "});",
    "",
  );
  if (nuxt) {
    lines.push(
      "// Nuxt resolves runtime config inside the app, so the variables are checked when read.",
      "function load() {",
      "  const config = useRuntimeConfig().public;",
      ...parseLines("  "),
      "  return result.data;",
      "}",
      "",
      "export const ENV = {",
      ...publicKeys.map((key) => `  get ${key}() {\n    return load().${key};\n  },`),
      "};",
      "",
    );
  } else {
    if (next) {
      lines.push(
        "// Next.js inlines a public variable only where code reads process.env.NEXT_PUBLIC_<NAME>",
        "// literally, so each one is named here. The check runs once, when the app loads.",
      );
    } else if (!svelte) {
      lines.push(
        "// Each variable is read by name so the bundler inlines it. The check runs once.",
      );
    }
    lines.push(...parseLines(""), "", "export const ENV = result.data;", "");
  }
  vfs.writeFile(path, lines.join("\n"));
  addPackageDependency({ vfs, packagePath: `${app}/package.json`, dependencies: ["zod"] });
}

export function writeDefaultServerEnv(
  vfs: VirtualFileSystem,
  app: string,
  keys: Set<string>,
  config: ProjectConfig,
): void {
  const vercel = (config.backend === "self" ? config.webDeploy : config.serverDeploy) === "vercel";
  const hasVercelOrigin = vercel && (keys.has("BETTER_AUTH_URL") || keys.has("CORS_ORIGIN"));
  const envCheck = config.addons.includes("env-check");
  const lines = [
    'import { config } from "dotenv";',
    ...(envCheck ? ["", 'import { parseEnvValue } from "./env.schema";'] : []),
    "",
    'config({ path: [".env.local", ".env"], quiet: true });',
    "",
  ];
  if (hasVercelOrigin) {
    lines.push(
      "const HTTP_SCHEME = /^https?:\\/\\//iu;",
      "",
      'function vercelOrigin(path = "") {',
      '  const url = process.env.VERCEL_ENV === "production"',
      "    ? process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL",
      "    : process.env.VERCEL_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL;",
      "  if (!url) return;",
      "  const { origin } = new URL(HTTP_SCHEME.test(url) ? url : `https://${url}`);",
      "  return origin + path;",
      "}",
      "",
    );
  }
  if (
    [...keys].some(
      (key) =>
        !key.startsWith("AXIOM_") &&
        !isOptionalTelemetryEnvKey(key) &&
        !getOptionalAuthEnvKeys(config).has(key),
    )
  ) {
    lines.push(
      "function required(key: string, fallback?: () => string | undefined) {",
      "  const value = process.env[key] || fallback?.();",
      "  if (!value) throw new Error(`Missing environment variable: ${key}`);",
      // With env-check, each variable is validated against src/env.schema.ts on first read.
      envCheck ? "  return parseEnvValue(key, value) as string;" : "  return value;",
      "}",
      "",
    );
  }
  const productionOnlyKeys = getProductionOnlyEnvKeys(config);
  if ([...keys].some((key) => productionOnlyKeys.has(key))) {
    lines.push(
      "/** Optional in local development, where the feature stays off until it is set. */",
      "function requiredInProduction(key: string) {",
      '  const local = process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test";',
      "  return local ? process.env[key] || undefined : required(key);",
      "}",
      "",
    );
  }
  const optionalKeys = getOptionalAuthEnvKeys(config);
  lines.push("export const ENV = {");
  for (const key of keys) {
    let value = `required("${key}")`;
    if (key.startsWith("AXIOM_") || isOptionalTelemetryEnvKey(key) || optionalKeys.has(key))
      value = `process.env.${key}`;
    else if (productionOnlyKeys.has(key)) value = `requiredInProduction("${key}")`;
    else if (hasVercelOrigin && key === "CORS_ORIGIN")
      value = 'required("CORS_ORIGIN", vercelOrigin)';
    else if (hasVercelOrigin && key === "BETTER_AUTH_URL") {
      const combined = config.backend !== "self" && config.webDeploy === "vercel";
      value = combined
        ? 'required("BETTER_AUTH_URL", () => vercelOrigin("/api/auth"))'
        : 'required("BETTER_AUTH_URL", vercelOrigin)';
    }
    lines.push(`  get ${key}() { return ${value}; },`);
  }
  lines.push("};", "");
  vfs.writeFile(`${app}/src/env.runtime.ts`, lines.join("\n"));
}
