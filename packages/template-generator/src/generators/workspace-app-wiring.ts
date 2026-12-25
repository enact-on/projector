import { appSignInPath, type Frontend, type ProjectConfig } from "@better-t-stack/types";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";

/**
 * Wiring that makes a generated app coexist with the apps already in the
 * project: a dev port nobody else uses, the shared workspace packages it
 * imports, and permission to call the existing API server.
 */

/**
 * Addons that attach to a specific app and must not be copied onto a generated one.
 * The AI addons wire the agent into the project's server and its chat pages into the
 * original web app, so a generated app leaves them out.
 */
export const APP_SCOPED_ADDONS = [
  "pwa",
  "tauri",
  "electrobun",
  "mastra",
  "assistant-ui",
  "copilotkit",
  "example-feature",
] as const;

/** Dev port each web framework template binds to when nothing overrides it. */
const DEFAULT_WEB_PORT = new Map<Frontend, number>([
  ["tanstack-router", 3001],
  ["tanstack-start", 3001],
  ["next", 3001],
  ["nuxt", 3001],
  ["solid", 3001],
  ["react-router", 5173],
  ["svelte", 5173],
  ["astro", 4321],
]);

const SERVER_PORT = 3000;
const FIRST_GENERATED_PORT = 3002;

/** Framework CLI defaults, checked in order, for apps that pin no port. */
const FRAMEWORK_DEFAULT_PORTS: ReadonlyArray<readonly [string, number]> = [
  ["next", 3000],
  ["nuxt", 3000],
  ["astro", 4321],
  ["@sveltejs/kit", 5173],
  ["@react-router/dev", 5173],
  ["expo", 8081],
  ["vite", 5173],
];

/** Files that may pin an app's port, relative to the app directory. */
export const PORT_CONFIG_FILES = [
  "vite.config.ts",
  "vite.config.js",
  "nuxt.config.ts",
  "astro.config.mjs",
  "src/index.ts",
] as const;

/** Server-side files that configure which origins may call the API. */
export const CORS_SOURCE_FILES = [
  "apps/server/src/index.ts",
  "apps/server/server/middleware/cors.ts",
] as const;
export const SERVER_ENV_RUNTIME_FILE = "apps/server/src/env.runtime.ts";
/** The API server's Zod env spec (env-check addon), which `env:check` validates `.env` against. */
export const SERVER_ENV_SPEC_FILE = "apps/server/src/env.schema.ts";
export const AUTH_PACKAGE_FILE = "packages/auth/src/index.ts";
export const SERVER_ENV_FILES = ["apps/server/.env", "apps/server/.env.example"] as const;

/** Varlock schema of the API server; replaces env.runtime.ts when the varlock addon is on. */
export const SERVER_ENV_SCHEMA_FILE = "apps/server/.env.schema";

const EXTRA_ORIGINS_KEY = "ADDITIONAL_CORS_ORIGINS";

/** Turborepo config; its `globalEnv` lists the variables tasks may read in strict env mode. */
export const TURBO_CONFIG_FILE = "turbo.json";

const DOTENV_KEY = /^\s*#?\s*([A-Z][A-Z0-9_]*)=/gm;

type PackageJson = {
  name?: string;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

/** Expo apps keep the SDK's own pins; everything else shares the workspace ranges. */
function manifestKind(pkg: PackageJson | undefined): "expo" | "other" {
  return pkg?.dependencies?.expo === undefined ? "other" : "expo";
}

function parseJson(raw: string | undefined): PackageJson | undefined {
  if (raw === undefined) return undefined;
  try {
    return JSON.parse(raw) as PackageJson;
  } catch {
    return undefined;
  }
}

function portFromScript(script: string | undefined): number | undefined {
  const match = script ? /(?:--port|-p)[ =](\d{2,5})\b/.exec(script) : null;
  return match ? Number(match[1]) : undefined;
}

function portFromSource(source: string | undefined): number | undefined {
  if (source === undefined) return undefined;
  const match =
    /\bport:\s*(\d{2,5})\b/.exec(source) ??
    /\.listen\(\s*(\d{2,5})\b/.exec(source) ??
    // Express, Fastify and Elysia entries: `const port = 3000;` or `Number(process.env.PORT) || 3000`.
    /\bconst port = (?:Number\(process\.env\.PORT\) \|\| )?(\d{2,5})\b/.exec(source);
  return match ? Number(match[1]) : undefined;
}

/** Ports already taken by the project's apps, including the API server. */
export function collectUsedPorts(existingFiles: Map<string, string>): Set<number> {
  const used = new Set<number>([SERVER_PORT]);
  const appDirs = new Set<string>();
  for (const filePath of existingFiles.keys()) {
    const match = /^apps\/([^/]+)\//.exec(filePath);
    if (match?.[1]) appDirs.add(match[1]);
  }

  for (const dir of appDirs) {
    const pkg = parseJson(existingFiles.get(`apps/${dir}/package.json`));
    let port = portFromScript(pkg?.scripts?.dev);
    for (const file of PORT_CONFIG_FILES) {
      if (port !== undefined) break;
      port = portFromSource(existingFiles.get(`apps/${dir}/${file}`));
    }
    if (port === undefined && pkg) {
      const deps = { ...pkg.dependencies, ...pkg.devDependencies };
      port = FRAMEWORK_DEFAULT_PORTS.find(([dep]) => dep in deps)?.[1];
    }
    if (port !== undefined) used.add(port);
  }
  return used;
}

export function pickFreePort(used: ReadonlySet<number>): number {
  let port = FIRST_GENERATED_PORT;
  while (used.has(port)) port += 1;
  return port;
}

const WEB_DEV_COMMAND = /\b(?:vite|vp|next|nuxt|astro|react-router)(?:\s+dev)?\b/;

/**
 * Pins a generated web app to `port`: the dev script, any config that names
 * the template's default port, and local URLs that point at it. Throws when the
 * dev script cannot be pinned, so an app never silently keeps a clashing port.
 */
export function applyWebPort(
  files: Map<string, string>,
  appDir: string,
  frontend: Frontend,
  port: number,
): void {
  const pkgPath = `${appDir}/package.json`;
  const pkg = parseJson(files.get(pkgPath));
  // An app Alchemy runs in dev keeps its script as `dev:bare`.
  const script = pkg?.scripts?.dev === undefined ? "dev:bare" : "dev";
  const dev = pkg?.scripts?.[script];
  if (!pkg?.scripts || dev === undefined) {
    throw new Error(`Cannot assign a dev port: ${pkgPath} has no dev script`);
  }
  if (/--port[ =]\d+/.test(dev)) {
    pkg.scripts[script] = dev.replace(/--port[ =]\d+/, `--port ${port}`);
  } else if (WEB_DEV_COMMAND.test(dev)) {
    pkg.scripts[script] = `${dev} --port ${port}`;
  } else {
    throw new Error(`Cannot assign a dev port: unrecognised dev script "${dev}" in ${pkgPath}`);
  }
  files.set(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);

  const defaultPort = DEFAULT_WEB_PORT.get(frontend);
  if (defaultPort === undefined) return;
  const portLiteral = new RegExp(`\\bport: ${defaultPort}\\b`, "g");
  const localUrl = new RegExp(`localhost:${defaultPort}\\b`, "g");
  for (const [filePath, content] of files) {
    if (!filePath.startsWith(`${appDir}/`) || filePath === pkgPath) continue;
    const next = content
      .replace(portLiteral, `port: ${port}`)
      .replace(localUrl, `localhost:${port}`);
    if (next !== content) files.set(filePath, next);
  }
}

/**
 * Moves a generated backend off the main server's port. Templates either pass a
 * literal 3000 to listen, or (Bun) export the app and let Bun bind to $PORT,
 * which Bun reads from the app's .env. Returns false if neither applies.
 */
export function applyBackendPort(
  files: Map<string, string>,
  appDir: string,
  port: number,
  runtime: ProjectConfig["runtime"],
): boolean {
  const entry = `${appDir}/src/index.ts`;
  const source = files.get(entry);
  if (source === undefined) return false;
  let applied = false;
  if (/\b3000\b/.test(source)) {
    files.set(entry, source.replace(/\b3000\b/g, String(port)));
    applied = true;
  }
  for (const envFile of [".env", ".env.example"]) {
    const envPath = `${appDir}/${envFile}`;
    let env = files.get(envPath);
    if (env === undefined && !(envFile === ".env" && runtime === "bun" && !applied)) continue;
    env = (env ?? "").replace(/localhost:3000\b/g, `localhost:${port}`);
    if (runtime === "bun" && !applied) {
      const separator = env === "" || env.endsWith("\n") ? "" : "\n";
      env = /^PORT=.*$/m.test(env)
        ? env.replace(/^PORT=.*$/m, `PORT=${port}`)
        : `${env}${separator}PORT=${port}\n`;
    }
    files.set(envPath, env);
  }
  return applied || runtime === "bun";
}

/**
 * Rewrites dependency versions in the given package dirs to the versions the
 * project already pins (root, existing packages and apps), so the new app does
 * not drift from the rest of the workspace and shares catalog entries.
 */
export function alignWithProjectVersions(
  readJson: (path: string) => string | undefined,
  writeJson: (path: string, content: string) => void,
  packageDirs: readonly string[],
  existingFiles: Map<string, string>,
): void {
  // Expo apps pin React, React Native and TypeScript to the versions their SDK was built
  // with (`19.3.0`, `~6.0.3`). Those pins must not leak into web apps and packages, and the
  // web ranges must not replace an Expo app's pins, so each side aligns with its own kind.
  const pinned = { expo: new Map<string, string>(), other: new Map<string, string>() };
  const isPlainRange = (version: string) =>
    !version.startsWith("workspace:") && !version.startsWith("catalog:");
  const manifests = [...existingFiles.keys()]
    .filter((path) => /^(?:package\.json|(?:apps|packages)\/[^/]+\/package\.json)$/.test(path))
    .sort((a, b) => (a === "package.json" ? -1 : b === "package.json" ? 1 : a.localeCompare(b)));
  for (const path of manifests) {
    const pkg = parseJson(existingFiles.get(path));
    // The root manifest only holds workspace tooling, which both kinds share.
    const kinds = path === "package.json" ? (["expo", "other"] as const) : [manifestKind(pkg)];
    for (const [dep, version] of Object.entries({
      ...pkg?.dependencies,
      ...pkg?.devDependencies,
    })) {
      if (!isPlainRange(version)) continue;
      for (const kind of kinds) if (!pinned[kind].has(dep)) pinned[kind].set(dep, version);
    }
  }

  for (const dir of packageDirs) {
    const path = `${dir}/package.json`;
    const pkg = parseJson(readJson(path));
    if (!pkg) continue;
    const kindPins = pinned[manifestKind(pkg)];
    let changed = false;
    for (const section of [pkg.dependencies, pkg.devDependencies]) {
      if (!section) continue;
      for (const [dep, version] of Object.entries(section)) {
        const existing = kindPins.get(dep);
        if (existing !== undefined && isPlainRange(version) && existing !== version) {
          section[dep] = existing;
          changed = true;
        }
      }
    }
    if (changed) writeJson(path, `${JSON.stringify(pkg, null, 2)}\n`);
  }
}

/**
 * Workspace packages (`@scope/<name>` → `packages/<name>`) that the app at
 * `appDir` depends on, directly or transitively, but the project lacks.
 */
export function findMissingWorkspacePackages(
  generated: (path: string) => string | undefined,
  appPackageJson: string,
  scope: string,
  existingFiles: Map<string, string>,
): string[] {
  const missing: string[] = [];
  const queue = [appPackageJson];
  const seen = new Set<string>();
  while (queue.length > 0) {
    const pkg = parseJson(generated(queue.shift() as string));
    const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
    for (const dep of Object.keys(deps)) {
      if (!dep.startsWith(`@${scope}/`)) continue;
      const dir = `packages/${dep.slice(scope.length + 2)}`;
      if (seen.has(dir)) continue;
      seen.add(dir);
      if (existingFiles.has(`${dir}/package.json`)) continue;
      if (generated(`${dir}/package.json`) === undefined) continue;
      missing.push(dir);
      queue.push(`${dir}/package.json`);
    }
  }
  return missing;
}

export interface CorsWiringResult {
  /** Existing project files to overwrite. */
  updates: Map<string, string>;
  /** Steps the user must do by hand, when a file did not match a known pattern. */
  manualSteps: string[];
}

/** Adds `KEY=` when the file does not list `key` yet. */
function addEnvKey(content: string, key: string): string {
  if (new RegExp(`^${key}=`, "m").test(content)) return content;
  const separator = content.length === 0 || content.endsWith("\n") ? "" : "\n";
  return `${content}${separator}${key}=\n`;
}

function addEnvOrigin(content: string, origin: string): string {
  const line = new RegExp(`^${EXTRA_ORIGINS_KEY}=(.*)$`, "m");
  const match = line.exec(content);
  if (match) {
    const origins = (match[1] ?? "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
    if (origins.includes(origin)) return content;
    return content.replace(line, `${EXTRA_ORIGINS_KEY}=${[...origins, origin].join(",")}`);
  }
  const separator = content.length === 0 || content.endsWith("\n") ? "" : "\n";
  return `${content}${separator}${EXTRA_ORIGINS_KEY}=${origin}\n`;
}

/**
 * Lets the existing API server and Better Auth accept requests from `origin`.
 * `CORS_ORIGIN` stays the single primary origin (it also builds redirect URLs),
 * and new origins go in a comma-separated `ADDITIONAL_CORS_ORIGINS` list. Only
 * code that matches the generated templates exactly is patched; anything else
 * becomes a manual step.
 */
export function allowOriginOnServer(
  existingFiles: Map<string, string>,
  config: Pick<ProjectConfig, "backend" | "auth">,
  origin: string,
): CorsWiringResult {
  const updates = new Map<string, string>();
  const manualSteps: string[] = [];
  if (config.backend === "self" || config.backend === "convex" || config.backend === "none") {
    return { updates, manualSteps };
  }

  const manualServerStep = `Allow ${origin} on the API server: add it to the CORS origins in apps/server${
    config.auth === "better-auth" ? " and to trustedOrigins in packages/auth/src/index.ts" : ""
  }.`;

  // ENV.ADDITIONAL_CORS_ORIGINS must be a string[] in both env setups: a getter in
  // the hand-written env.runtime.ts, or an array item in the varlock schema.
  const envUpdates = new Map<string, string>();
  const envRuntime = existingFiles.get(SERVER_ENV_RUNTIME_FILE);
  const envSchema = existingFiles.get(SERVER_ENV_SCHEMA_FILE);
  if (envRuntime !== undefined) {
    if (!envRuntime.includes(EXTRA_ORIGINS_KEY)) {
      // The getter as generated (one line) or as formatted (a block).
      const getter = /(\n([ \t]*)get CORS_ORIGIN\(\) \{(?:[^\n]*\},|\n[\s\S]*?\n\2\},))/;
      const match = getter.exec(envRuntime);
      if (!match || !envRuntime.includes("process.env")) {
        return { updates, manualSteps: [manualServerStep] };
      }
      const indent = match[2] ?? "  ";
      const extraGetter = [
        `${indent}get ${EXTRA_ORIGINS_KEY}() {`,
        `${indent}  return (process.env.${EXTRA_ORIGINS_KEY} ?? "")`,
        `${indent}    .split(",")`,
        `${indent}    .map((value) => value.trim())`,
        `${indent}    .filter(Boolean);`,
        `${indent}},`,
      ].join("\n");
      envUpdates.set(SERVER_ENV_RUNTIME_FILE, envRuntime.replace(getter, `$1\n${extraGetter}`));
    }
    // With env-check, `env:check` rejects a variable the server's spec does not declare.
    const envSpec = existingFiles.get(SERVER_ENV_SPEC_FILE);
    if (envSpec !== undefined && !envSpec.includes(EXTRA_ORIGINS_KEY)) {
      const fields = /^const fields = \{\r?\n/m;
      if (fields.test(envSpec)) {
        envUpdates.set(
          SERVER_ENV_SPEC_FILE,
          envSpec.replace(
            fields,
            (line) => `${line}  ${EXTRA_ORIGINS_KEY}: z.string().min(1).optional(),\n`,
          ),
        );
      } else {
        manualSteps.push(
          `Declare ${EXTRA_ORIGINS_KEY} (optional, comma-separated origins) in ${SERVER_ENV_SPEC_FILE}.`,
        );
      }
    }
  } else if (envSchema !== undefined && /^CORS_ORIGIN=/m.test(envSchema)) {
    if (!new RegExp(`^${EXTRA_ORIGINS_KEY}=`, "m").test(envSchema)) {
      const separator = envSchema.endsWith("\n") ? "" : "\n";
      envUpdates.set(
        SERVER_ENV_SCHEMA_FILE,
        `${envSchema}${separator}\n# Origins of apps added with \`generate app\`, allowed besides CORS_ORIGIN.\n# @required=false @type=array(url)\n${EXTRA_ORIGINS_KEY}=\n`,
      );
    }
  } else {
    return { updates, manualSteps: [manualServerStep] };
  }

  let serverPatched = false;
  for (const filePath of CORS_SOURCE_FILES) {
    const source = existingFiles.get(filePath);
    if (source === undefined) continue;
    if (source.includes(EXTRA_ORIGINS_KEY)) {
      serverPatched = true;
      continue;
    }
    // One pass over the three template forms: `ENV.CORS_ORIGIN,`,
    // `[ENV.CORS_ORIGIN]` and `[ENV.CORS_ORIGIN, ...more]`.
    const extra = `...(ENV.${EXTRA_ORIGINS_KEY} ?? [])`;
    const next = source.replace(
      /origin: (?:ENV\.CORS_ORIGIN,|\[ENV\.CORS_ORIGIN\]|\[ENV\.CORS_ORIGIN, )/g,
      (match) => {
        if (match.endsWith("CORS_ORIGIN,")) return `origin: [ENV.CORS_ORIGIN, ${extra}],`;
        if (match.endsWith("]")) return `origin: [ENV.CORS_ORIGIN, ${extra}]`;
        return `origin: [ENV.CORS_ORIGIN, ${extra}, `;
      },
    );
    if (next !== source) {
      updates.set(filePath, next);
      serverPatched = true;
    }
  }
  if (!serverPatched) {
    return { updates: new Map(), manualSteps: [manualServerStep] };
  }
  for (const [path, content] of envUpdates) updates.set(path, content);

  if (config.auth === "better-auth") {
    const authSource = existingFiles.get(AUTH_PACKAGE_FILE);
    if (authSource !== undefined && !authSource.includes(EXTRA_ORIGINS_KEY)) {
      const next = authSource
        .replace(
          /(\n([ \t]*)CORS_ORIGIN: string;)/,
          `$1\n$2${EXTRA_ORIGINS_KEY}?: readonly string[];`,
        )
        .replace(
          // On one line (formatted) or one origin per line (as generated).
          /trustedOrigins: \[(\s*)env\.CORS_ORIGIN(?=\s*[,\]])/,
          `trustedOrigins: [$1env.CORS_ORIGIN, ...(env.${EXTRA_ORIGINS_KEY} ?? [])`,
        );
      if (next.includes(`?: readonly string[];`) && next.includes(`...(env.${EXTRA_ORIGINS_KEY}`)) {
        updates.set(AUTH_PACKAGE_FILE, next);
      } else {
        manualSteps.push(`Add ${origin} to trustedOrigins in packages/auth/src/index.ts.`);
      }
    } else if (authSource === undefined) {
      manualSteps.push(`Add ${origin} to Better Auth trustedOrigins.`);
    }
  }
  if (config.auth === "clerk") {
    manualSteps.push(`Add ${origin} to Clerk authorizedParties in packages/api/src/context.ts.`);
  }

  let wroteEnv = false;
  for (const filePath of SERVER_ENV_FILES) {
    const content = existingFiles.get(filePath);
    if (content === undefined) continue;
    // .env.example is committed: it lists the key empty, like every other one, and bootstrap
    // fills a fresh clone's .env from the local value kept in .env.
    const next = filePath.endsWith(".example")
      ? addEnvKey(content, EXTRA_ORIGINS_KEY)
      : addEnvOrigin(content, origin);
    if (next !== content) updates.set(filePath, next);
    wroteEnv = true;
  }
  if (!wroteEnv) {
    manualSteps.push(`Set ${EXTRA_ORIGINS_KEY}=${origin} in apps/server/.env.`);
  }
  return { updates, manualSteps };
}

const APP_ORIGINS_KEY = "APP_ORIGINS";
const APP_ORIGINS_ENV_FILES = [...SERVER_ENV_FILES, "apps/web/.env", "apps/web/.env.example"];
const PERMISSIONS_FILE = "packages/auth/src/permissions.ts";

function addAppOrigin(content: string, entry: string): string {
  const line = new RegExp(`^${APP_ORIGINS_KEY}=(.*)$`, "m");
  const match = line.exec(content);
  if (!match) return content;
  const entries = (match[1] ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  if (entries.includes(entry)) return content;
  return content.replace(line, `${APP_ORIGINS_KEY}=${[...entries, entry].join(",")}`);
}

/**
 * Tells the Better Auth app-access check which app `origin` belongs to: adds
 * `name=origin` to APP_ORIGINS in the server env. Projects without user-type
 * app access have no APP_ORIGINS line and are left alone. An app that
 * packages/auth/src/permissions.ts does not list yet becomes a manual step.
 */
export function registerAppOrigin(
  existingFiles: Map<string, string>,
  appName: string,
  origin: string,
): CorsWiringResult {
  const updates = new Map<string, string>();
  const manualSteps: string[] = [];
  let registered = false;
  for (const filePath of APP_ORIGINS_ENV_FILES) {
    const content = existingFiles.get(filePath);
    if (content === undefined) continue;
    const next = addAppOrigin(content, `${appName}=${origin}`);
    if (next !== content) updates.set(filePath, next);
    if (new RegExp(`^${APP_ORIGINS_KEY}=`, "m").test(content)) registered = true;
  }
  const permissions = existingFiles.get(PERMISSIONS_FILE);
  if (registered && permissions !== undefined && !permissions.includes(`"${appName}"`)) {
    manualSteps.push(
      `Add "${appName}" to APPS in ${PERMISSIONS_FILE} and to the user types that may sign in to it.`,
    );
  }
  return { updates, manualSteps };
}

/**
 * With separate sessions, a web app after the first signs in through its own Better Auth
 * instance at `/api/<name>-auth`: its auth client gets that base path. Returns the client files
 * it changed; none means the app has no Better Auth client.
 */
export function pointAuthClientAtOwnSignIn(
  files: Map<string, string>,
  appDir: string,
  appName: string,
): string[] {
  const path = appSignInPath(appName);
  const changed: string[] = [];
  for (const [file, content] of files) {
    if (!file.startsWith(`${appDir}/`) || !content.includes("createAuthClient({")) continue;
    const next = content
      .replace("createAuthClient({", `createAuthClient({\n  basePath: "${path}",`)
      // A base URL with a path wins over basePath (same-host deploys); point it there too.
      .replaceAll('new URL("/api/auth",', `new URL("${path}",`);
    files.set(file, next);
    changed.push(file);
  }
  return changed;
}

/** npm/bun overrides: a version, or nested overrides for a dependency's own deps. */
type OverrideValue = string | { [dependency: string]: OverrideValue };

/** The root package.json settings that `addRootRequirements` merges. */
type RootSettings = { overrides?: Record<string, OverrideValue> };

/** The pnpm-workspace.yaml settings that `addRootRequirements` merges. */
type PnpmWorkspaceSettings = {
  overrides?: Record<string, string>;
  allowBuilds?: Record<string, boolean | string>;
  minimumReleaseAgeExclude?: string[];
};

/** Adds entries of `required` missing from `current`; existing values always win. */
function addMissingEntries<V>(
  current: Record<string, V> | undefined,
  required: Record<string, V> | undefined,
): Record<string, V> | undefined {
  if (required === undefined) return current;
  const merged = { ...current };
  for (const [key, value] of Object.entries(required)) {
    if (!(key in merged)) merged[key] = value;
  }
  return Object.keys(merged).length > 0 ? merged : undefined;
}

function parseRootSettings(raw: string | undefined): RootSettings | undefined {
  if (raw === undefined) return undefined;
  try {
    return JSON.parse(raw) as RootSettings;
  } catch {
    return undefined;
  }
}

function parseWorkspaceSettings(raw: string): PnpmWorkspaceSettings {
  return (parseYaml(raw) as PnpmWorkspaceSettings | null) ?? {};
}

/** Updated root manifests; a file is present only when it changed. */
export interface RootRequirementUpdates {
  /** New root package.json content. */
  root?: string;
  /** New pnpm-workspace.yaml content. */
  workspace?: string;
}

/**
 * Root package-manager settings a framework needs to install and build, such as
 * the `@next/env` override for varlock or pnpm's `allowBuilds`. The pipeline
 * computes them for the new app; they are added to the project's real root
 * manifests without changing any setting the project already has.
 */
export function addRootRequirements(
  existingRoot: string | undefined,
  pipelineRoot: string | undefined,
  existingWorkspace: string | undefined,
  pipelineWorkspace: string | undefined,
): RootRequirementUpdates {
  const result: RootRequirementUpdates = {};

  const root = parseRootSettings(existingRoot);
  const generatedRoot = parseRootSettings(pipelineRoot);
  if (root && generatedRoot) {
    const overrides = addMissingEntries(root.overrides, generatedRoot.overrides);
    if (overrides && JSON.stringify(overrides) !== JSON.stringify(root.overrides)) {
      result.root = `${JSON.stringify({ ...root, overrides }, null, 2)}\n`;
    }
  }

  if (existingWorkspace !== undefined && pipelineWorkspace !== undefined) {
    const workspace = parseWorkspaceSettings(existingWorkspace);
    const generated = parseWorkspaceSettings(pipelineWorkspace);
    const next: PnpmWorkspaceSettings = { ...workspace };
    const overrides = addMissingEntries(workspace.overrides, generated.overrides);
    if (overrides) next.overrides = overrides;
    const allowBuilds = addMissingEntries(workspace.allowBuilds, generated.allowBuilds);
    if (allowBuilds) next.allowBuilds = allowBuilds;
    if (generated.minimumReleaseAgeExclude?.length) {
      next.minimumReleaseAgeExclude = [
        ...new Set([
          ...(workspace.minimumReleaseAgeExclude ?? []),
          ...generated.minimumReleaseAgeExclude,
        ]),
      ];
    }
    if (JSON.stringify(next) !== JSON.stringify(workspace)) {
      result.workspace = stringifyYaml(next);
    }
  }
  return result;
}

/**
 * When Alchemy (packages/infra) runs an app in development, the pipeline moves
 * its `dev` script to `dev:bare`. A generated app is not in the infra config, so
 * it gets its own `dev` back. Returns true when that happened.
 */
export function detachFromInfraDev(files: Map<string, string>, appDir: string): boolean {
  const pkgPath = `${appDir}/package.json`;
  const pkg = parseJson(files.get(pkgPath));
  const bare = pkg?.scripts?.["dev:bare"];
  if (!pkg?.scripts || bare === undefined || pkg.scripts.dev !== undefined) return false;
  const { "dev:bare": _bare, ...scripts } = pkg.scripts;
  pkg.scripts = { dev: bare, ...scripts };
  files.set(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
  return true;
}

/**
 * Adds the variables declared in the given dotenv files to `turbo.json`'s `globalEnv`.
 * Turborepo's strict env mode hides every variable it does not list from tasks, so a key
 * missing there builds without its value (a production bundle without its captcha key).
 * Returns the updated file, or undefined when nothing changes or the file has no globalEnv.
 */
export function addTurboGlobalEnv(
  turboRaw: string | undefined,
  envFiles: Iterable<string>,
): string | undefined {
  if (turboRaw === undefined) return undefined;
  let turbo: { globalEnv?: string[] };
  try {
    turbo = JSON.parse(turboRaw) as { globalEnv?: string[] };
  } catch {
    return undefined;
  }
  if (!Array.isArray(turbo.globalEnv)) return undefined;
  const listed = new Set(turbo.globalEnv);
  const covered = (key: string) =>
    listed.has(key) ||
    [...listed].some((entry) => entry.endsWith("*") && key.startsWith(entry.slice(0, -1)));
  const added = new Set<string>();
  for (const content of envFiles) {
    for (const match of content.matchAll(DOTENV_KEY)) {
      if (!covered(match[1]!)) added.add(match[1]!);
    }
  }
  if (added.size === 0) return undefined;
  turbo.globalEnv = [...turbo.globalEnv, ...added].sort();
  const indent = /^[ \t]+(?=")/m.exec(turboRaw)?.[0] ?? "\t";
  return `${JSON.stringify(turbo, null, indent)}${turboRaw.endsWith("\n") ? "\n" : ""}`;
}
