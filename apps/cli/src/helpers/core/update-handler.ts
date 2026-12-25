import path from "node:path";

import type { UpdateInput } from "@better-t-stack/types";
import { intro, log, outro } from "@clack/prompts";
import { Result } from "better-result";
import pc from "picocolors";

import type { ProjectConfig } from "../../types";
import { readBtsConfig, updateBtsConfig } from "../../utils/bts-config";
import { isSilent } from "../../utils/context";
import { CLIError, type UserCancelledError } from "../../utils/errors";
import { formatCode } from "../../utils/file-formatter";
import { getLatestCLIVersion } from "../../utils/get-latest-cli-version";
import { validateAgentSafePathInput } from "../../utils/input-hardening";
import { renderTitle } from "../../utils/render-title";
import { warnRetiredSelections } from "../../utils/retired-selections";
import { detectProjectConfig } from "./detect-project-config";
import { type GenerateHandlerOptions, buildProjectConfig, runGenerate } from "./generate-handler";
import {
  checkRepository,
  commitTemplate,
  findTemplateCommit,
  mergeTemplate,
  previewMerge,
  ProjectGit,
  type TemplateUpdate,
} from "./template-update";

export interface UpdateResult extends Partial<TemplateUpdate> {
  success: boolean;
  projectDir: string;
  /** False when the generator writes the project as it already is. */
  updated?: boolean;
  dryRun?: boolean;
  /** Commands to run next, in order. */
  nextCommands?: string[];
  error?: string;
}

export async function updateHandler(
  input: UpdateInput,
  options: GenerateHandlerOptions = {},
): Promise<UpdateResult | undefined> {
  return runGenerate({
    command: "update",
    input,
    options,
    internal: () => updateInternal(input),
    failure: (error) => ({ success: false, projectDir: input.projectDir ?? "", error }),
  });
}

async function updateInternal(
  input: UpdateInput,
): Promise<Result<UpdateResult, UserCancelledError | CLIError>> {
  const projectDirInput = input.projectDir ?? process.cwd();
  const hardening = validateAgentSafePathInput(projectDirInput, "projectDir");
  if (hardening.isErr()) {
    return Result.err(new CLIError({ message: hardening.error.message, cause: hardening.error }));
  }
  const projectDir = path.resolve(projectDirInput);

  if (!isSilent()) {
    renderTitle();
    intro(pc.magenta(input.dryRun ? "Preview an update" : "Update the project"));
  }

  const [detected, btsConfig] = await Promise.all([
    detectProjectConfig(projectDir),
    readBtsConfig(projectDir),
  ]);
  if (!detected || !btsConfig) {
    return Result.err(
      new CLIError({
        message: `No Better-T-Stack project found in "${projectDir}". Make sure bts.jsonc exists.`,
      }),
    );
  }
  warnRetiredSelections(detected.retiredSelections);
  const config: ProjectConfig = {
    ...buildProjectConfig(detected, projectDir, detected.packageManager),
    dbSetupOptions: detected.dbSetupOptions,
    serverCompute: btsConfig.serverCompute,
    userRoles: detected.userRoles,
    rls: detected.rls,
    separateSessions: detected.separateSessions,
    extraApps: btsConfig.extraApps,
  };

  return Result.tryPromise({
    try: () => updateProject(projectDir, config, input),
    catch: (cause: unknown) =>
      cause instanceof CLIError
        ? cause
        : new CLIError({ message: cause instanceof Error ? cause.message : String(cause), cause }),
  });
}

async function updateProject(
  projectDir: string,
  config: ProjectConfig,
  input: UpdateInput,
): Promise<UpdateResult> {
  const git = new ProjectGit(projectDir);
  await checkRepository(git);
  const template = await findTemplateCommit(git, input.base);
  const version = getLatestCLIVersion();
  if (!isSilent()) log.info(pc.dim("Generating the project as it would look today"));
  const generated = await commitTemplate(git, config, template, version);
  const { commit, staleFiles } = generated;
  const upToDate = (): UpdateResult => {
    if (!isSilent()) {
      reportStaleFiles(staleFiles);
      outro(pc.green("Already up to date"));
    }
    return { success: true, projectDir, updated: false, staleFiles };
  };
  if (commit === undefined) return upToDate();

  if (input.dryRun) {
    const preview = await previewMerge(git, template, { commit, staleFiles });
    if (preview.changedFiles.length === 0) return upToDate();
    if (!isSilent()) {
      report("Would change", preview);
      outro(pc.dim("Dry run · project unchanged"));
    }
    return { success: true, projectDir, updated: true, dryRun: true, ...preview };
  }

  const update = await mergeTemplate(
    git,
    template,
    { commit, staleFiles },
    async (file, content) => (await formatCode(file, content)) ?? content,
  );
  if (update.changedFiles.length === 0) return upToDate();
  const recorded = await updateBtsConfig(projectDir, { version });
  if (recorded.isOk()) await git.run(["add", "--", "bts.jsonc"]);

  const hasConflicts = update.conflicts.length > 0;
  const nextCommands = [
    `${config.packageManager} install`,
    `${config.packageManager} run check-types`,
    // Tracked files only: untracked ones are not part of the update.
    "git commit --all --no-edit",
  ];
  if (!isSilent()) {
    report("Changed", update);
    log.info(
      [
        `Nothing is committed yet. ${hasConflicts ? "Resolve the conflicts, review" : "Review"} the changes with ${pc.cyan("git diff HEAD")}, then:`,
        ...nextCommands.map((command) => `  ${pc.cyan(command)}`),
        `To undo the update: ${pc.cyan("git merge --abort")}`,
        "Merge it to your main branch with a merge commit. A squash drops the history the next update builds on, and it would show you old conflicts again.",
      ].join("\n"),
    );
    outro(pc.magenta("Update merged"));
  }
  return { success: true, projectDir, updated: true, ...update, nextCommands };
}

const MAX_LISTED = 40;

function list(files: readonly string[]): string {
  const shown = files.slice(0, MAX_LISTED).map((file) => `  ${file}`);
  if (files.length > MAX_LISTED) shown.push(`  and ${files.length - MAX_LISTED} more`);
  return shown.join("\n");
}

function report(title: string, update: TemplateUpdate) {
  log.message(`${title} ${update.changedFiles.length} files\n${pc.dim(list(update.changedFiles))}`);
  if (update.conflicts.length > 0) {
    log.warn(`Conflicts with your changes\n${pc.yellow(list(update.conflicts))}`);
  }
  if (update.keptValues.length > 0) {
    log.warn(`Kept your value where both changed\n${pc.dim(list(update.keptValues))}`);
  }
  reportStaleFiles(update.staleFiles);
}

function reportStaleFiles(files: readonly string[]) {
  if (files.length === 0) return;
  log.message(
    `No longer generated; delete them if nothing of yours uses them\n${pc.dim(list(files))}`,
  );
}
