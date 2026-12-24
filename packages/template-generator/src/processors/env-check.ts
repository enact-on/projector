import type { ProjectConfig } from "@better-t-stack/types";

import type { VirtualFileSystem } from "../core/virtual-fs";
import { addPackageDependency } from "../utils/add-deps";
import { getOptionalAuthEnvKeys } from "./auth-env";
import { getProductionOnlyEnvKeys } from "./production-env";

/**
 * Sentry DSNs, PostHog settings and the OneSignal app ID are optional: the SDKs stay
 * disabled until they are set.
 */
export function isOptionalTelemetryEnvKey(key: string): boolean {
  return /(^|_)SENTRY_DSN$|(^|_)POSTHOG_(PROJECT_TOKEN|HOST)$|(^|_)ONESIGNAL_APP_ID$/.test(key);
}

/** Prefixes frameworks use to expose a variable to browser or mobile bundles. */
export const PUBLIC_ENV_PREFIX = /^(VITE_|NEXT_PUBLIC_|NUXT_PUBLIC_|PUBLIC_|EXPO_PUBLIC_)/;

export function hasEnvCheck(config: ProjectConfig): boolean {
  return config.addons.includes("env-check");
}

function usesVercelOrigin(config: ProjectConfig): boolean {
  return config.webDeploy === "vercel" || config.serverDeploy === "vercel";
}

/**
 * Zod expression for one variable. Mirrors the types the varlock schema assigns, so both
 * env setups accept the same values.
 */
export function zodTypeFor(key: string, config: ProjectConfig): string {
  if (key.startsWith("AXIOM_")) {
    return key === "AXIOM_EDGE_URL" ? "z.url().optional()" : "z.string().min(1).optional()";
  }
  if (isOptionalTelemetryEnvKey(key)) {
    return key.endsWith("_HOST") ? "z.url().optional()" : "z.string().min(1).optional()";
  }
  if (key === "NODE_ENV") return 'z.enum(["development", "production", "test"]).optional()';
  // Migrations and `db:rls` connect as the owner; the deployed server never needs it.
  if (key === "DATABASE_OWNER_URL") return "z.string().min(1).optional()";
  // Comma-separated origins of extra apps, allowed besides CORS_ORIGIN; empty when there are none.
  if (key === "ADDITIONAL_CORS_ORIGINS") return "z.string().min(1).optional()";
  // Better Auth plugin keys that switch a feature off while empty (social providers, Stripe prices).
  if (getOptionalAuthEnvKeys(config).has(key)) return "z.string().min(1).optional()";
  // Checked by `env.runtime.ts` where NODE_ENV is known; a local .env may leave them empty.
  if (getProductionOnlyEnvKeys(config).has(key)) return "z.string().min(1).optional()";
  // On Vercel these fall back to the deployment URL when unset.
  const vercelFallback =
    usesVercelOrigin(config) && (key === "BETTER_AUTH_URL" || key === "CORS_ORIGIN");
  let type = "z.string().min(1)";
  if (key === "BETTER_AUTH_SECRET") {
    type = 'z.string().min(32, "Use at least 32 characters, e.g. `openssl rand -base64 32`.")';
  } else if (
    key.endsWith("SERVER_URL") &&
    config.webDeploy === "vercel" &&
    config.serverDeploy === "vercel"
  ) {
    type = 'z.string().regex(/^(?:https?:\\/\\/|\\/(?!\\/))/u, "Use an absolute URL or a /path.")';
  } else if ((key.endsWith("URL") && key !== "DATABASE_URL") || key === "CORS_ORIGIN") {
    type = "z.url()";
  }
  return vercelFallback ? `${type}.optional()` : type;
}

/** Writes `src/env.schema.ts`, the single Zod spec for an app's environment variables. */
export function writeEnvSpec(
  vfs: VirtualFileSystem,
  app: string,
  keys: Set<string>,
  config: ProjectConfig,
): void {
  const sorted = [...keys].sort();
  const productionOnlyKeys = getProductionOnlyEnvKeys(config);
  const publicKeys = sorted.filter((key) => PUBLIC_ENV_PREFIX.test(key));
  const lines = [
    'import z from "zod";',
    "",
    "// The environment spec for this app. `env:check` validates .env, .env.local and",
    "// .env.example against it, and the server reads its variables through it.",
    "const fields = {",
    ...sorted.flatMap((key) => [
      ...(productionOnlyKeys.has(key) ? ["  // Required in production."] : []),
      `  ${key}: ${zodTypeFor(key, config)},`,
    ]),
    "};",
    "",
    "export const envSchema = z.object(fields);",
    "",
    "export type Env = z.infer<typeof envSchema>;",
    "",
    "const fieldsByKey = new Map<string, z.ZodType>(Object.entries(fields));",
    "",
    "export const envKeys = [...fieldsByKey.keys()];",
    "",
    "/** Variables bundled into client code. Everything else must stay on the server. */",
    `export const publicEnvKeys = ${JSON.stringify(publicKeys)} as const;`,
    "",
    "/** Validates one variable against the spec and returns it, or throws a readable error. */",
    "export function parseEnvValue(key: string, value: string | undefined) {",
    "  const schema = fieldsByKey.get(key);",
    "  if (!schema) return value;",
    "  const result = schema.safeParse(value);",
    "  if (!result.success) {",
    "    throw new Error(`Invalid environment variable ${key}: ${z.prettifyError(result.error)}`);",
    "  }",
    "  return value;",
    "}",
    "",
  ];
  vfs.writeFile(`${app}/src/env.schema.ts`, lines.join("\n"));
  addPackageDependency({ vfs, packagePath: `${app}/package.json`, dependencies: ["zod"] });
}

/** Root `env:check` scripts. With varlock, its own schema validation does the work. */
export function writeEnvCheckScripts(
  vfs: VirtualFileSystem,
  config: ProjectConfig,
  varlockApps: string[],
): void {
  const root = vfs.readJson<{ scripts?: Record<string, string> }>("package.json");
  if (!root) return;
  root.scripts ??= {};
  if (varlockApps.length) {
    root.scripts["env:check"] = varlockApps
      .map((app) => `varlock load --path ./${app}/`)
      .join(" && ");
  } else {
    // Node 22.18+ runs TypeScript files directly; Bun always has.
    const runner = config.packageManager === "bun" ? "bun" : "node";
    root.scripts["env:check"] = `${runner} scripts/check-env.ts`;
    root.scripts["env:check:examples"] = `${runner} scripts/check-env.ts --examples`;
  }
  vfs.writeJson("package.json", root);
}
