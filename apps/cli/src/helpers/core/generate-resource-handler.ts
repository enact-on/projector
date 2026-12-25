import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import {
  EMBEDDED_TEMPLATES,
  planResource,
  VirtualFileSystem,
} from "@better-t-stack/template-generator";
import { intro, log, outro } from "@clack/prompts";
import { Result } from "better-result";
import pc from "picocolors";

import type { PackageManager, ScaffoldResourceInput } from "../../types";
import { isSilent } from "../../utils/context";
import { CLIError, type UserCancelledError } from "../../utils/errors";
import { formatCode } from "../../utils/file-formatter";
import { validateAgentSafePathInput } from "../../utils/input-hardening";
import { renderTitle } from "../../utils/render-title";
import { warnRetiredSelections } from "../../utils/retired-selections";
import { detectProjectConfig } from "./detect-project-config";
import {
  buildProjectConfig,
  type GenerateHandlerOptions,
  runGenerate,
  writePlannedTree,
} from "./generate-handler";
import { installDependencies } from "./install-dependencies";

export interface GenerateResourceResult {
  success: boolean;
  kind: "resource";
  projectDir: string;
  name: string;
  /** New files. */
  createdFiles?: string[];
  /** Project files the resource was added to. */
  updatedFiles?: string[];
  /** Changes to make by hand, because a project file no longer has the code to extend. */
  manualSteps?: string[];
  /** Commands to run next, in order. */
  nextCommands?: string[];
  dryRun?: boolean;
  error?: string;
}

export async function generateResourceHandler(
  input: ScaffoldResourceInput,
  options: GenerateHandlerOptions = {},
): Promise<GenerateResourceResult | undefined> {
  return runGenerate({
    input,
    options,
    internal: () => generateResourceInternal(input),
    failure: (message) => ({
      success: false,
      kind: "resource",
      projectDir: input.projectDir ?? "",
      name: input.name,
      error: message,
    }),
  });
}

async function generateResourceInternal(
  input: ScaffoldResourceInput,
): Promise<Result<GenerateResourceResult, UserCancelledError | CLIError>> {
  const app = input.app ?? "web";
  for (const [value, field] of [
    [input.projectDir ?? process.cwd(), "projectDir"],
    [app, "app"],
  ] as const) {
    const hardening = validateAgentSafePathInput(value, field);
    if (hardening.isErr()) {
      return Result.err(new CLIError({ message: hardening.error.message, cause: hardening.error }));
    }
  }
  if (!/^[a-z0-9][a-z0-9._-]*$/u.test(app)) {
    return Result.err(new CLIError({ message: `"${app}" is not the name of a folder in apps/.` }));
  }
  const projectDir = path.resolve(input.projectDir ?? process.cwd());

  if (!isSilent()) {
    renderTitle();
    intro(pc.magenta("Generate a resource"));
  }

  const detected = await detectProjectConfig(projectDir);
  if (!detected) {
    return Result.err(
      new CLIError({
        message: `No Better-T-Stack project found in "${projectDir}". Make sure bts.jsonc exists.`,
      }),
    );
  }
  warnRetiredSelections(detected.retiredSelections);
  const packageManager = input.packageManager ?? detected.packageManager;
  const config = buildProjectConfig(detected, projectDir, packageManager);

  const planned = Result.try({
    try: () =>
      planResource({
        config,
        name: input.name,
        plural: input.plural,
        fields: input.fields,
        app,
        read: (file) => {
          const fullPath = path.join(projectDir, file);
          return existsSync(fullPath) ? readFileSync(fullPath, "utf8") : undefined;
        },
        templates: EMBEDDED_TEMPLATES,
      }),
    catch: (cause: unknown) =>
      new CLIError({ message: cause instanceof Error ? cause.message : String(cause), cause }),
  });
  if (planned.isErr()) return Result.err(planned.error);
  const { files, updates, manualSteps, route, needsInstall } = planned.value;

  const nextCommands = [
    ...(needsInstall && !input.install ? [`${packageManager} install`] : []),
    pushCommand(packageManager),
  ];
  const outcome: GenerateResourceResult = {
    success: true,
    kind: "resource",
    projectDir,
    name: input.name,
    createdFiles: [...files.keys()],
    updatedFiles: [...updates.keys()],
    manualSteps,
    nextCommands,
  };

  if (input.dryRun) {
    if (!isSilent()) {
      reportFiles("Would create", outcome.createdFiles);
      reportFiles("Would update", outcome.updatedFiles);
      outro(pc.dim("Dry run · project unchanged"));
    }
    return Result.ok({ ...outcome, dryRun: true });
  }

  const vfs = new VirtualFileSystem();
  for (const [file, content] of files) {
    vfs.writeFile(file, (await formatCode(file, content)) ?? content);
  }
  // The project's own files keep their formatting.
  for (const [file, content] of updates) vfs.writeFile(file, content);

  const reserveDir = [...files.keys()]
    .map((file) => path.dirname(file))
    .find((dir) => dir.startsWith(`apps/${app}/src/components/`))!;
  const written = await writePlannedTree({
    vfs,
    projectDir,
    config,
    reserveDir: path.join(projectDir, reserveDir),
    reserveErrorMessage: `Already in the project: ${reserveDir}`,
    // New files count too: if writing fails, they are removed again.
    modifiedFiles: [...updates.keys(), ...files.keys()],
  });
  if (written.isErr()) return Result.err(written.error);

  if (input.install && needsInstall) await installDependencies({ projectDir, packageManager });

  if (!isSilent()) {
    reportFiles("Created", outcome.createdFiles);
    reportFiles("Updated", outcome.updatedFiles);
    if (manualSteps.length > 0) {
      log.warn(pc.yellow(`Finish by hand:\n${manualSteps.map((step) => `• ${step}`).join("\n")}`));
    }
    log.info(
      `Next: ${nextCommands.map((command) => pc.cyan(command)).join(", then ")}, and open ${pc.cyan(route)}`,
    );
    outro(pc.magenta("Resource generated"));
  }
  return Result.ok(outcome);
}

/**
 * Turborepo runs the root `db:push` in its terminal UI, since drizzle-kit may ask questions.
 * Without a terminal, such as for an agent, the package's own script is the one that works.
 */
function pushCommand(packageManager: PackageManager): string {
  if (process.stdin.isTTY === true) return `${packageManager} run db:push`;
  if (packageManager === "npm") return "npm run db:push -w packages/db";
  if (packageManager === "pnpm") return "pnpm --filter ./packages/db run db:push";
  return "bun run --cwd packages/db db:push";
}

function reportFiles(title: string, files: readonly string[] = []) {
  if (files.length > 0)
    log.message(`${title}\n${pc.dim(files.map((file) => `  ${file}`).join("\n"))}`);
}
