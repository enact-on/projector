import { Result } from "better-result";

import type { CLIInput, ProjectConfig } from "./types";
import { getProvidedFlags, processFlags, validateArrayOptions } from "./utils/config-processing";
import { validateConfigForProgrammaticUse, validateFullConfig } from "./utils/config-validation";
import { type CLIError, ValidationError } from "./utils/errors";
import { extractAndValidateProjectName } from "./utils/project-name-validation";

type ValidationResult<T> = Result<T, ValidationError | CLIError>;

const coreStackFlags = new Set([
  "database",
  "orm",
  "backend",
  "runtime",
  "frontend",
  "addons",
  "auth",
  "dbSetup",
  "payments",
  "emailRenderer",
  "emailDeploy",
  "i18n",
  "i18nOptions",
  "api",
  "webDeploy",
  "serverDeploy",
]);

/** True when any flag that picks the core stack was given (`--yes` then fills in the rest). */
export function hasCoreStackFlags(providedFlags: Set<string>): boolean {
  return [...providedFlags].some((flag) => coreStackFlags.has(flag));
}

export function processAndValidateFlags(
  options: CLIInput,
  providedFlags: Set<string>,
  projectName?: string,
): ValidationResult<Partial<ProjectConfig>> {
  if (options.yolo) {
    const cfg = processFlags(options, projectName);
    const validatedProjectNameResult = extractAndValidateProjectName(
      projectName,
      options.projectDirectory,
    );
    if (validatedProjectNameResult.isOk() && validatedProjectNameResult.value) {
      cfg.projectName = validatedProjectNameResult.value;
    }
    return Result.ok(cfg);
  }

  const arrayOptionsResult = validateArrayOptions(options);
  if (arrayOptionsResult.isErr()) {
    return Result.err(arrayOptionsResult.error);
  }

  const config = processFlags(options, projectName);

  const validatedProjectNameResult = extractAndValidateProjectName(
    projectName,
    options.projectDirectory,
  );
  if (validatedProjectNameResult.isErr()) {
    return Result.err(validatedProjectNameResult.error);
  }
  if (validatedProjectNameResult.value) {
    config.projectName = validatedProjectNameResult.value;
  }

  const fullConfigResult = validateFullConfig(config, providedFlags, options);
  if (fullConfigResult.isErr()) {
    return Result.err(fullConfigResult.error);
  }

  return Result.ok(config);
}

export function processProvidedFlagsWithoutValidation(
  options: CLIInput,
  projectName?: string,
): ValidationResult<Partial<ProjectConfig>> {
  const config = processFlags(options, projectName);

  const validatedProjectNameResult = extractAndValidateProjectName(
    projectName,
    options.projectDirectory,
  );
  if (validatedProjectNameResult.isErr()) {
    return Result.err(validatedProjectNameResult.error);
  }
  if (validatedProjectNameResult.value) {
    config.projectName = validatedProjectNameResult.value;
  }

  return Result.ok(config);
}

export function validateConfigCompatibility(
  config: Partial<ProjectConfig>,
  providedFlags?: Set<string>,
  options?: CLIInput,
): ValidationResult<void> {
  if (options?.yolo) return Result.ok(undefined);
  if (options && providedFlags) {
    return validateFullConfig(config, providedFlags, options);
  } else {
    return validateConfigForProgrammaticUse(config);
  }
}

export function validateResolvedConfigCompatibility(config: ProjectConfig): ValidationResult<void> {
  return validateFullConfig(config, coreStackFlags, config);
}

export { getProvidedFlags };
