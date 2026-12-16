import { buildWorkspaceAppConfig, EMBEDDED_TEMPLATES } from "@better-t-stack/template-generator";
import { FULLSTACK_FRONTENDS, normalizeApps, type ExtraApp } from "@better-t-stack/types";
import { Result } from "better-result";

import type { ProjectConfig } from "../../types";
import { TASK_RUNNER_ADDONS } from "../../utils/compatibility-rules";
import { CLIError } from "../../utils/errors";
import { validateResolvedConfigCompatibility } from "../../validation";

interface AppsInput {
  apps?: Parameters<typeof normalizeApps>[0];
  template?: string;
  frontend?: ProjectConfig["frontend"];
  backend?: ProjectConfig["backend"];
  runtime?: ProjectConfig["runtime"];
}

type SplitInput<T> = Omit<T, "apps"> & Pick<AppsInput, "frontend" | "backend" | "runtime">;

/**
 * Turns `apps` into the single-app fields the rest of `create` uses (the first
 * app of each kind) plus the extra apps generated after it. Input without
 * `apps` passes through unchanged.
 */
export function splitCreateApps<T extends AppsInput>(
  input: T,
): Result<{ input: SplitInput<T>; extraApps: ExtraApp[] }, CLIError> {
  const { apps, ...rest } = input;
  if (apps === undefined) return Result.ok({ input: rest, extraApps: [] });
  if (input.template !== undefined && input.template !== "none") {
    return Result.err(
      new CLIError({ message: "`apps` cannot be combined with a template; pass one or the other" }),
    );
  }
  if (input.frontend !== undefined || input.backend !== undefined || input.runtime !== undefined) {
    return Result.err(
      new CLIError({
        message: "`apps` replaces `frontend`, `backend` and `runtime`; pass one or the other",
      }),
    );
  }

  const normalized = normalizeApps(apps);
  if (!normalized.ok) {
    return Result.err(
      new CLIError({
        message: `Invalid apps:\n${normalized.errors.map((error) => `  - ${error}`).join("\n")}`,
      }),
    );
  }
  const { frontend, backend, runtime, extraApps } = normalized.value;
  const split: SplitInput<T> = { ...rest, frontend, backend };
  if (runtime !== undefined) split.runtime = runtime;
  return Result.ok({ input: split, extraApps });
}

/**
 * Checks each extra app against the final project config, as `generate app`
 * does before adding an app to an existing project.
 */
export function validateExtraApps(
  config: ProjectConfig,
  extraApps: readonly ExtraApp[],
): Result<void, CLIError> {
  if (extraApps.length === 0) return Result.ok(undefined);
  if (!TASK_RUNNER_ADDONS.some((addon) => config.addons.includes(addon))) {
    return Result.err(
      new CLIError({
        message:
          "More than one app of a kind needs a task runner: add the turborepo, nx or vite-plus addon.",
      }),
    );
  }
  for (const app of extraApps) {
    if (
      config.backend === "self" &&
      app.kind === "frontend" &&
      !(FULLSTACK_FRONTENDS as readonly string[]).includes(app.frontend)
    ) {
      return Result.err(
        new CLIError({
          message: `apps/${app.name}: in a fullstack project (backend "self") every web app serves its own API, so "${app.frontend}" cannot be added. Pick one of: ${FULLSTACK_FRONTENDS.join(", ")}.`,
        }),
      );
    }
    const appConfig = Result.try({
      try: () =>
        buildWorkspaceAppConfig({
          config,
          ...app,
          existingFiles: new Map(),
          templates: EMBEDDED_TEMPLATES,
        }),
      catch: (cause: unknown) =>
        new CLIError({
          message: `apps/${app.name}: ${cause instanceof Error ? cause.message : String(cause)}`,
          cause,
        }),
    });
    if (appConfig.isErr()) return Result.err(appConfig.error);
    const compatibility = validateResolvedConfigCompatibility(appConfig.value);
    if (compatibility.isErr()) {
      return Result.err(
        new CLIError({
          message: `apps/${app.name}: ${compatibility.error.message}`,
          cause: compatibility.error,
        }),
      );
    }
  }
  return Result.ok(undefined);
}
