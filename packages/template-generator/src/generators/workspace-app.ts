import type {
  Backend,
  Frontend,
  Runtime,
  I18nCompatibility,
  I18nConfigInput,
  ProjectConfig,
} from "@better-t-stack/types";
import {
  BETTER_AUTH_PLUGIN_ADDONS,
  CAPTCHA_ADDONS,
  validateI18nCompatibility,
} from "@better-t-stack/types";
import { Result } from "better-result";

import { VirtualFileSystem } from "../core/virtual-fs";
import { runProjectPipeline } from "../generator";
import { processCatalogs } from "../post-process/catalogs";
import { addAppToAgentsMd, AGENTS_MD_PATH } from "../processors/agents-md";
import {
  addKnipAppWorkspace,
  KNIP_CONFIG_FILE,
  type KnipWorkspace,
} from "../processors/knip-config";
import { BOOTSTRAP_FILE, updateBootstrapDefaults } from "../utils/bootstrap-defaults";
import { extractAndRenameSubtree } from "./extract-subtree";
import { ALCHEMY_RUN_FILE, planAstroAlchemyApp } from "./workspace-app-alchemy";
import {
  addRootRequirements,
  APP_SCOPED_ADDONS,
  alignWithProjectVersions,
  allowOriginOnServer,
  pointAuthClientAtOwnSignIn,
  registerAppOrigin,
  applyBackendPort,
  applyWebPort,
  collectUsedPorts,
  addTurboGlobalEnv,
  detachFromInfraDev,
  findMissingWorkspacePackages,
  pickFreePort,
  TURBO_CONFIG_FILE,
} from "./workspace-app-wiring";
import type { RootPackageJson } from "./workspace-package";
import { CATALOG_PACKAGE_PATHS } from "./workspace-paths";

export type WorkspaceAppKind = "frontend" | "backend" | "mobile";

/** Directory the existing handlers always generate into for each app kind. */
const CANONICAL_APP_PATH = {
  frontend: "apps/web",
  mobile: "apps/native",
  backend: "apps/server",
} satisfies Record<WorkspaceAppKind, string>;

/** Root files handlers may mutate; only catalog changes may be persisted from them. */
const ROOT_CATALOG_FILES = ["package.json", "pnpm-workspace.yaml"] as const;

export interface PlanWorkspaceAppInput {
  /** Base project config: projectName is the package scope, plus api/auth/db/backend/addons. */
  config: ProjectConfig;
  kind: WorkspaceAppKind;
  /** App name used for both `apps/<name>` and the bare package.json name. */
  name: string;
  /** Required when kind is "frontend" or "mobile". */
  frontend?: Frontend;
  /** Required when kind is "backend". */
  backend?: Backend;
  /**
   * Runtime for a backend app. Defaults to the project's runtime, or to Bun when
   * the project has no server runtime of its own (a fullstack or Convex project).
   */
  runtime?: Runtime;
  /**
   * Preloaded EXISTING project files: root package.json and pnpm-workspace.yaml,
   * packages/<name>/package.json, plus the files that pin each app's port and the
   * server/auth files that configure allowed origins.
   */
  existingFiles: Map<string, string>;
  /** Embedded Handlebars templates. */
  templates: Map<string, string>;
}

export interface PlanWorkspaceAppResult {
  /** Final destination paths (apps/<name>/...) mapped to file content. */
  files: Map<string, string>;
  /** Changed root-level files to persist: package.json and/or pnpm-workspace.yaml. */
  rootFiles: Map<string, string>;
  /** Existing project files changed to accept the new app (server CORS, auth, env). */
  projectFileUpdates: Map<string, string>;
  /** Shared workspace packages generated because the app needs them and the project lacked them. */
  addedPackages: string[];
  /**
   * Source files of existing workspace packages the app depends on, as this app's
   * stack scaffolds them (a Solid app needs `packages/auth/src/client.ts`, say).
   * Write only the ones missing on disk; never overwrite the project's own.
   */
  packageFilesIfMissing: Map<string, string>;
  /**
   * Binary files among `files` (content "[Binary file]") mapped to the template
   * they are copied from; write each with its source so it reaches disk.
   */
  binarySources: Map<string, string>;
  /** Dev port assigned to the app, when it serves one. */
  port?: number;
  /** Env generation target, only when the app was wired into the root scripts. */
  envGeneratePath?: string;
  warnings: string[];
}

const NATIVE_FRONTENDS: readonly Frontend[] = ["native-bare", "native-uniwind", "native-unistyles"];

/** Only these preloaded files seed the generation VFS; app files would leak into the extraction. */
function seedsGenerationVfs(path: string): boolean {
  return (
    ROOT_CATALOG_FILES.some((root) => root === path) ||
    /^packages\/[^/]+\/package\.json$/.test(path)
  );
}

interface WorkspaceManifest {
  name?: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  scripts?: Record<string, string>;
}

function parseManifest(content: string | undefined): WorkspaceManifest | undefined {
  if (content === undefined) return undefined;
  return Result.try((): WorkspaceManifest => JSON.parse(content)).unwrapOr(undefined);
}

function workspaceDependencies(manifest: WorkspaceManifest | undefined): string[] {
  return Object.entries({ ...manifest?.dependencies, ...manifest?.devDependencies })
    .filter(([, version]) => version.startsWith("workspace:"))
    .map(([name]) => name);
}

/**
 * The scaffolded sources of the project's existing packages that the new app
 * reaches through its workspace dependencies (transitively). Manifests stay the
 * project's own; only source files are offered, to add where missing.
 */
function existingPackageFiles(
  vfs: VirtualFileSystem,
  appFiles: Map<string, string>,
  appDir: string,
  existingFiles: Map<string, string>,
): Map<string, string> {
  const dirByName = new Map<string, string>();
  for (const [path, content] of existingFiles) {
    const match = /^(packages\/[^/]+)\/package\.json$/.exec(path);
    if (!match?.[1]) continue;
    const name = parseManifest(content)?.name;
    if (name) dirByName.set(name, match[1]);
  }

  const queue = workspaceDependencies(parseManifest(appFiles.get(`${appDir}/package.json`)));
  const reached = new Set<string>();
  while (queue.length > 0) {
    const dir = dirByName.get(queue.shift() ?? "");
    if (dir === undefined || reached.has(dir)) continue;
    reached.add(dir);
    queue.push(...workspaceDependencies(vfs.readJson<WorkspaceManifest>(`${dir}/package.json`)));
  }

  const files = new Map<string, string>();
  for (const dir of reached) {
    for (const path of vfs.getAllFiles()) {
      if (!path.startsWith(`${dir}/`) || path === `${dir}/package.json`) continue;
      const content = vfs.readFile(path);
      if (content !== undefined) files.set(path, content);
    }
  }
  return files;
}

/** Appends `command` unless the existing script already contains it. */
function appendCommand(existing: string | undefined, command: string): string {
  if (existing?.includes(command)) return existing;
  return [existing, command].filter((part): part is string => Boolean(part)).join(" && ");
}

/**
 * Addons whose app-level output is web UI: captcha widgets, the Better Auth plugin pages,
 * and Sentry and PostHog, which require a web frontend. A generated backend or mobile app
 * leaves them out; their server side lives in shared packages such as packages/auth.
 */
const WEB_ONLY_ADDONS: readonly string[] = [
  ...CAPTCHA_ADDONS,
  ...BETTER_AUTH_PLUGIN_ADDONS,
  "sentry",
  "posthog",
];

/** Addons that run in web and mobile apps, but not in a generated backend app. */
const CLIENT_ONLY_ADDONS: readonly string[] = ["onesignal"];

/**
 * A backend or mobile plan has no web frontend: nothing to deploy as a web app,
 * and no place for web-only addons (their server side lives in shared packages).
 */
function withoutWebApp(config: ProjectConfig): ProjectConfig {
  return {
    ...config,
    webDeploy: "none",
    addons: config.addons.filter((addon) => !WEB_ONLY_ADDONS.includes(addon)),
  };
}

/** Project config narrowed to the single app being generated. */
export function buildWorkspaceAppConfig(input: PlanWorkspaceAppInput): ProjectConfig {
  const base: ProjectConfig = {
    ...input.config,
    git: false,
    install: false,
    addons: input.config.addons.filter(
      (addon) => !(APP_SCOPED_ADDONS as readonly string[]).includes(addon),
    ),
  };

  if (input.kind === "backend") {
    if (input.backend === undefined) {
      throw new Error('`backend` is required when `kind` is "backend"');
    }
    const backendConfig = withoutWebApp(base);
    return {
      ...backendConfig,
      runtime: input.runtime ?? (base.runtime === "none" ? "bun" : base.runtime),
      // OneSignal runs in web and mobile apps; a backend app has nowhere to mount it.
      addons: backendConfig.addons.filter((addon) => !CLIENT_ONLY_ADDONS.includes(addon)),
      frontend: [],
      backend: input.backend,
    };
  }

  if (input.frontend === undefined) {
    throw new Error(`\`frontend\` is required when \`kind\` is "${input.kind}"`);
  }
  if (input.kind === "mobile") {
    return { ...withoutWebApp(base), frontend: [input.frontend] };
  }
  return { ...base, frontend: [input.frontend] };
}

/**
 * i18n surfaces introduced by the app being planned. The app's own framework
 * (or backend) is the only surface it adds, excluding surfaces the host project
 * already owns.
 */
function newAppI18nConfig(input: PlanWorkspaceAppInput): I18nConfigInput {
  if (input.kind === "backend") return { backend: input.backend };
  return { frontend: input.frontend === undefined ? [] : [input.frontend] };
}

/**
 * Compatibility of the new app's surface against the project's library (D9).
 * `undefined` when the project has no i18n to inherit.
 */
function getNewAppI18nCompatibility(input: PlanWorkspaceAppInput): I18nCompatibility | undefined {
  const library = input.config.i18n;
  if (library === "none") return undefined;
  return validateI18nCompatibility(library, newAppI18nConfig(input));
}

/**
 * Plans a single new app inside an existing monorepo. Reuses the canonical app
 * template handlers, then extracts and renames the generated subtree to
 * `apps/<name>`. Pure: all work happens in-memory on a VirtualFileSystem.
 */
export async function planWorkspaceApp(
  input: PlanWorkspaceAppInput,
): Promise<PlanWorkspaceAppResult> {
  const { existingFiles, templates } = input;
  const vfs = new VirtualFileSystem();

  for (const [path, content] of existingFiles) {
    if (seedsGenerationVfs(path)) vfs.writeFile(path, content);
  }

  const config = buildWorkspaceAppConfig(input);
  // Varlock is opt-in in the full generator (upstream #1317). Incremental app
  // generation into a workspace that is already varlock-wired keeps that wiring.
  if (!config.addons.includes("varlock")) {
    const rootPkgRaw = existingFiles.get("package.json");
    let usesVarlock = [...existingFiles.keys()].some((p) => p.endsWith(".env.schema"));
    if (!usesVarlock && rootPkgRaw) {
      try {
        const rootPkg = JSON.parse(rootPkgRaw) as {
          dependencies?: Record<string, string>;
          devDependencies?: Record<string, string>;
          workspaces?: { catalog?: Record<string, string> };
          scripts?: Record<string, string>;
        };
        usesVarlock =
          rootPkg.dependencies?.varlock !== undefined ||
          rootPkg.devDependencies?.varlock !== undefined ||
          rootPkg.workspaces?.catalog?.varlock !== undefined ||
          Object.values(rootPkg.scripts ?? {}).some((c) => c.includes("varlock"));
      } catch {
        usesVarlock = false;
      }
    }
    if (usesVarlock) config.addons.push("varlock");
  }
  const i18nCompatibility = getNewAppI18nCompatibility(input);
  if (i18nCompatibility !== undefined && !i18nCompatibility.isCompatible) {
    throw new Error(i18nCompatibility.reason);
  }

  // Run exactly what `create` runs, so the app gets the same auth, API client,
  // dependencies and env as the same app in a fresh project.
  await runProjectPipeline(vfs, templates, config);

  // The pipeline rewrites root files and package manifests for a full scaffold
  // using only the apps in this plan. Restore the project's real ones: they are
  // what the catalog step must see, and only the catalog step and the new app's
  // env wiring below may persist root changes.
  const pipelineRoot = vfs.readFile("package.json");
  const pipelineWorkspace = vfs.readFile("pnpm-workspace.yaml");
  for (const [path, content] of existingFiles) {
    if (seedsGenerationVfs(path)) vfs.writeFile(path, content);
  }
  const rootRequirements = addRootRequirements(
    existingFiles.get("package.json"),
    pipelineRoot,
    existingFiles.get("pnpm-workspace.yaml"),
    pipelineWorkspace,
  );
  if (rootRequirements.root !== undefined) vfs.writeFile("package.json", rootRequirements.root);
  if (rootRequirements.workspace !== undefined) {
    vfs.writeFile("pnpm-workspace.yaml", rootRequirements.workspace);
  }

  const canonicalPath = CANONICAL_APP_PATH[input.kind];
  const appDir = `apps/${input.name}`;
  const addedPackages = findMissingWorkspacePackages(
    (path) => vfs.readFile(path),
    `${canonicalPath}/package.json`,
    input.config.projectName,
    existingFiles,
  );
  // The pipeline also scaffolded the project's other apps and packages from
  // templates. Those manifests are not the project's real ones; drop them so the
  // catalog step only sees the existing project plus what this plan adds.
  const planned = new Set([canonicalPath, ...addedPackages]);
  for (const dir of CATALOG_PACKAGE_PATHS) {
    if (dir === "." || planned.has(dir) || existingFiles.has(`${dir}/package.json`)) continue;
    vfs.deleteFile(`${dir}/package.json`);
  }

  alignWithProjectVersions(
    (path) => vfs.readFile(path),
    (path, content) => vfs.writeFile(path, content),
    [canonicalPath, ...addedPackages],
    existingFiles,
  );
  processCatalogs(vfs, config, [canonicalPath, ...addedPackages], true);

  const files = extractAndRenameSubtree(vfs, canonicalPath, appDir, input.name);
  for (const packageDir of addedPackages) {
    for (const [path, content] of extractAndRenameSubtree(vfs, packageDir, packageDir)) {
      files.set(path, content);
    }
  }

  const packageFilesIfMissing = existingPackageFiles(vfs, files, appDir, existingFiles);
  const binarySources = new Map<string, string>();
  for (const path of files.keys()) {
    const original = path.startsWith(`${appDir}/`)
      ? `${canonicalPath}${path.slice(appDir.length)}`
      : path;
    const source = vfs.getSourcePath(original);
    if (source !== undefined) binarySources.set(path, source);
  }

  const warnings: string[] =
    i18nCompatibility?.isCompatible === true ? [...i18nCompatibility.warnings] : [];
  let envGeneratePath: string | undefined;

  if (files.has(`apps/${input.name}/.env.schema`)) {
    const command = `varlock codegen --path ./apps/${input.name}/`;
    const rootPackageJson = vfs.readJson<RootPackageJson>("package.json");
    const hasVarlockDependency =
      rootPackageJson?.dependencies?.varlock !== undefined ||
      rootPackageJson?.devDependencies?.varlock !== undefined;
    const rootScripts = rootPackageJson?.scripts;
    const envGenerate = rootScripts?.["env:generate"];
    const postinstall = rootScripts?.postinstall;

    if (
      hasVarlockDependency &&
      rootPackageJson !== undefined &&
      (envGenerate !== undefined || postinstall !== undefined)
    ) {
      rootPackageJson.scripts = {
        ...rootScripts,
        "env:generate": appendCommand(envGenerate, command),
        postinstall: appendCommand(postinstall, command),
      };
      // env-check's varlock form validates each app's schema in turn.
      const envCheck = rootScripts?.["env:check"];
      if (envCheck?.startsWith("varlock load ")) {
        rootPackageJson.scripts["env:check"] = appendCommand(
          envCheck,
          `varlock load --path ./apps/${input.name}/`,
        );
      }
      vfs.writeJson("package.json", rootPackageJson);
      envGeneratePath = `apps/${input.name}`;
    } else {
      warnings.push(
        `This project is not wired for varlock env codegen; run "varlock codegen --path ./apps/${input.name}/" (or "${config.packageManager} run env:generate" in apps/${input.name}) to generate env types.`,
      );
    }
  }

  const rootFiles = new Map<string, string>();
  for (const path of ROOT_CATALOG_FILES) {
    const written = vfs.readFile(path);
    if (written === undefined) continue;
    const previous = existingFiles.get(path);
    // Keep the project's final newline; the catalog step rewrites the file without one.
    const current = previous?.endsWith("\n") && !written.endsWith("\n") ? `${written}\n` : written;
    if (previous === undefined || previous.trimEnd() !== current.trimEnd()) {
      rootFiles.set(path, current);
    }
  }

  let port: number | undefined;
  let projectFileUpdates = new Map<string, string>();
  const isWebApp =
    input.kind === "frontend" &&
    input.frontend !== undefined &&
    !NATIVE_FRONTENDS.includes(input.frontend);

  const infraDeploy = existingFiles.has("packages/infra/package.json")
    ? " packages/infra does not deploy it yet: add it to packages/infra/alchemy.run.ts."
    : "";
  // Astro builds only through Alchemy, so it joins the project's stack and keeps
  // its `dev:bare`: Alchemy dev serves it, and a `dev` script would start a
  // second server on the same port.
  const alchemyRun = existingFiles.get(ALCHEMY_RUN_FILE);
  const renderAlchemyRun =
    isWebApp && input.frontend === "astro" && alchemyRun !== undefined
      ? planAstroAlchemyApp(alchemyRun, config, input.name)
      : undefined;
  if (renderAlchemyRun === undefined && detachFromInfraDev(files, appDir)) {
    // Some templates leave the build to Alchemy (Astro gets its adapter there).
    const buildNote = parseManifest(files.get(`${appDir}/package.json`))?.scripts?.build
      ? ""
      : " It has no build script of its own: Alchemy builds it once it is in packages/infra/alchemy.run.ts.";
    warnings.push(
      `${appDir} runs with its own dev script, outside Alchemy dev.${infraDeploy}${buildNote}`,
    );
  }
  if (
    isWebApp &&
    input.config.addons.includes("sentry") &&
    input.config.webDeploy === "cloudflare" &&
    (input.frontend === "next" || input.frontend === "nuxt")
  ) {
    warnings.push(
      input.frontend === "next"
        ? `When you add ${appDir} to ${ALCHEMY_RUN_FILE}, use ${appDir}/worker.ts as its Worker main (it wraps the OpenNext Worker with Sentry) and bind NEXT_PUBLIC_SENTRY_DSN.`
        : `When you add ${appDir} to ${ALCHEMY_RUN_FILE}, bind NUXT_PUBLIC_SENTRY_DSN: sentry.cloudflare.config.ts reads it from the Worker env.`,
    );
  }
  const workersBackend = input.kind === "backend" && config.runtime === "workers";
  if (workersBackend) {
    warnings.push(
      `${appDir} is a Workers app; Alchemy runs and deploys Workers, so add it to packages/infra/alchemy.run.ts.`,
    );
  }

  if (input.config.portless !== true && !workersBackend && (isWebApp || input.kind === "backend")) {
    port = pickFreePort(collectUsedPorts(existingFiles));
    if (isWebApp && input.frontend !== undefined) {
      applyWebPort(files, appDir, input.frontend, port);
      const origin = `http://localhost:${port}`;
      const cors = allowOriginOnServer(existingFiles, input.config, origin);
      const access = registerAppOrigin(
        new Map([...existingFiles, ...cors.updates]),
        input.name,
        origin,
      );
      projectFileUpdates = new Map([...cors.updates, ...access.updates]);
      warnings.push(...cors.manualSteps, ...access.manualSteps);
    } else if (!applyBackendPort(files, appDir, port, config.runtime)) {
      warnings.push(
        `Could not find the listen port in ${appDir}/src/index.ts; change it from 3000 to ${port} so it does not clash with apps/server.`,
      );
      port = undefined;
    }
  }

  if (renderAlchemyRun !== undefined) {
    projectFileUpdates.set(ALCHEMY_RUN_FILE, renderAlchemyRun(port));
    warnings.push(
      `Added ${appDir} to ${ALCHEMY_RUN_FILE}: Alchemy builds, deploys and runs it in dev${port === undefined ? "" : ` on port ${port}`}. Allow its deployed URL in the API server's CORS_ORIGIN before it calls the API in production.`,
    );
  }

  if (isWebApp && input.config.separateSessions === true) {
    pointAuthClientAtOwnSignIn(files, appDir, input.name);
  }

  if (isWebApp && input.config.backend === "convex") {
    warnings.push(`Copy the Convex deployment URL from apps/web/.env into ${appDir}/.env.`);
  }
  if (addedPackages.length > 0) {
    warnings.push(
      `Added shared package${addedPackages.length > 1 ? "s" : ""} ${addedPackages.join(", ")} for ${appDir}.`,
    );
  }

  // Strict env mode hides unlisted variables from tasks: list the new app's keys, and any the
  // wiring above added to existing env files, in turbo.json.
  const isEnvFile = (path: string) => /(^|\/)\.env(\.example)?$/.test(path);
  const turbo = addTurboGlobalEnv(existingFiles.get(TURBO_CONFIG_FILE), [
    ...[...files].filter(([path]) => isEnvFile(path)).map(([, content]) => content),
    ...[...projectFileUpdates].filter(([path]) => isEnvFile(path)).map(([, content]) => content),
  ]);
  if (turbo !== undefined) projectFileUpdates.set(TURBO_CONFIG_FILE, turbo);
  // `bootstrap` fills each app's .env from local defaults: add the new app's, and refresh those
  // of apps whose .env the wiring changed.
  const bootstrapScript = existingFiles.get(BOOTSTRAP_FILE);
  const bootstrap =
    bootstrapScript === undefined
      ? undefined
      : updateBootstrapDefaults(bootstrapScript, [...files, ...projectFileUpdates]);
  if (bootstrap !== undefined) projectFileUpdates.set(BOOTSTRAP_FILE, bootstrap);
  // knip only applies settings to the workspaces knip.json names: give the new app the ones
  // the first app of its kind gets (Next.js's @swc/helpers, env and route entries).
  const plannedKnip = vfs.readJson<{ workspaces?: { [dir: string]: KnipWorkspace } }>(
    KNIP_CONFIG_FILE,
  );
  const knip = addKnipAppWorkspace(
    existingFiles.get(KNIP_CONFIG_FILE),
    plannedKnip?.workspaces?.[canonicalPath],
    appDir,
  );
  if (knip !== undefined) projectFileUpdates.set(KNIP_CONFIG_FILE, knip);
  const guide = addAppToAgentsMd(existingFiles.get(AGENTS_MD_PATH), input.name, input.kind);
  if (guide !== undefined) projectFileUpdates.set(AGENTS_MD_PATH, guide);

  const result: PlanWorkspaceAppResult = {
    files,
    rootFiles,
    projectFileUpdates,
    addedPackages,
    packageFilesIfMissing,
    binarySources,
    warnings,
  };
  if (port !== undefined) result.port = port;
  if (envGeneratePath !== undefined) {
    result.envGeneratePath = envGeneratePath;
  }
  return result;
}
