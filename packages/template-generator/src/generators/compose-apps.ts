import type { Backend, Frontend, ProjectConfig, Runtime } from "@better-t-stack/types";

import type { VirtualFileSystem } from "../core/virtual-fs";
import { AGENTS_MD_PATH } from "../processors/agents-md";
import { KNIP_CONFIG_FILE } from "../processors/knip-config";
import { BOOTSTRAP_FILE } from "../utils/bootstrap-defaults";
import {
  planWorkspaceApp,
  type PlanWorkspaceAppResult,
  type WorkspaceAppKind,
} from "./workspace-app";
import { ALCHEMY_RUN_FILE } from "./workspace-app-alchemy";
import {
  AUTH_PACKAGE_FILE,
  CORS_SOURCE_FILES,
  PORT_CONFIG_FILES,
  SERVER_ENV_FILES,
  SERVER_ENV_RUNTIME_FILE,
  SERVER_ENV_SCHEMA_FILE,
  SERVER_ENV_SPEC_FILE,
  TURBO_CONFIG_FILE,
} from "./workspace-app-wiring";
import { WORKSPACE_PACKAGE_DIRS } from "./workspace-paths";

/**
 * The existing project files the app planner reads: root manifests, every
 * workspace package manifest, each app's manifest and port files, the server
 * and auth files that decide allowed origins, and the Alchemy stack.
 *
 * `packageDirs` and `appDirs` are the directory names under `packages/` and
 * `apps/`. Disk (`generate app`) and the in-memory project (`create`) both load
 * exactly these paths, so an app planned either way is wired the same.
 */
export function appPlanningFilePaths(
  packageDirs: readonly string[],
  appDirs: readonly string[],
): string[] {
  const paths = new Set<string>(["package.json", "pnpm-workspace.yaml"]);
  for (const dir of packageDirs) paths.add(`packages/${dir}/package.json`);
  for (const dir of WORKSPACE_PACKAGE_DIRS) paths.add(`${dir}/package.json`);
  for (const dir of appDirs) {
    paths.add(`apps/${dir}/package.json`);
    for (const file of PORT_CONFIG_FILES) paths.add(`apps/${dir}/${file}`);
  }
  for (const file of [
    ...CORS_SOURCE_FILES,
    SERVER_ENV_RUNTIME_FILE,
    SERVER_ENV_SPEC_FILE,
    AUTH_PACKAGE_FILE,
    ...SERVER_ENV_FILES,
    SERVER_ENV_SCHEMA_FILE,
    ALCHEMY_RUN_FILE,
    TURBO_CONFIG_FILE,
    BOOTSTRAP_FILE,
    KNIP_CONFIG_FILE,
    AGENTS_MD_PATH,
  ]) {
    paths.add(file);
  }
  return [...paths];
}

/** The planner's view of a project held in a virtual file system. */
export function collectAppPlanningFiles(vfs: VirtualFileSystem): Map<string, string> {
  const dirsUnder = (parent: string) =>
    vfs.listDir(parent).filter((name) => vfs.directoryExists(`${parent}/${name}`));
  const files = new Map<string, string>();
  for (const path of appPlanningFilePaths(dirsUnder("packages"), dirsUnder("apps"))) {
    const content = vfs.readFile(path);
    if (content !== undefined) files.set(path, content);
  }
  return files;
}

export interface ComposeWorkspaceAppInput {
  /** Project config the app inherits shared settings from. */
  config: ProjectConfig;
  kind: WorkspaceAppKind;
  name: string;
  frontend?: Frontend;
  backend?: Backend;
  runtime?: Runtime;
  templates: Map<string, string>;
}

export interface ComposeWorkspaceAppResult extends PlanWorkspaceAppResult {
  /** Shared-package files the app needed and the project lacked, now written. */
  addedPackageFiles: string[];
}

/**
 * Plans a new app against the project in `vfs` and applies the plan to it, as
 * `generate app` does on disk: the app's files, root manifest and catalog
 * changes, server/auth origin updates, and shared-package files the project is
 * missing (never overwriting the project's own).
 */
export async function composeWorkspaceApp(
  vfs: VirtualFileSystem,
  input: ComposeWorkspaceAppInput,
): Promise<ComposeWorkspaceAppResult> {
  if (vfs.directoryExists(`apps/${input.name}`)) {
    throw new Error(`App already exists: apps/${input.name}`);
  }
  const plan = await planWorkspaceApp({
    config: input.config,
    kind: input.kind,
    name: input.name,
    frontend: input.frontend,
    backend: input.backend,
    runtime: input.runtime,
    existingFiles: collectAppPlanningFiles(vfs),
    templates: input.templates,
  });

  for (const [path, content] of plan.files) {
    vfs.writeFile(path, content, plan.binarySources.get(path));
  }
  for (const files of [plan.rootFiles, plan.projectFileUpdates]) {
    for (const [path, content] of files) vfs.writeFile(path, content);
  }
  const addedPackageFiles: string[] = [];
  for (const [path, content] of plan.packageFilesIfMissing) {
    if (vfs.fileExists(path)) continue;
    vfs.writeFile(path, content);
    addedPackageFiles.push(path);
  }
  return { ...plan, addedPackageFiles };
}
