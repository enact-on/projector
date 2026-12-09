import { validateAccessConfig } from "@better-t-stack/types";
import { Result } from "better-result";

import type { ProjectConfig } from "../../types";
import { CLIError } from "../../utils/errors";

/** User types are admin plugin roles, so choosing them turns the auth-admin addon on. */
export function withUserRolesAddon(config: ProjectConfig): ProjectConfig {
  if (config.userRoles === undefined || config.auth !== "better-auth") return config;
  if (config.addons.includes("auth-admin")) return config;
  return {
    ...config,
    addons: [...config.addons.filter((addon) => addon !== "none"), "auth-admin"],
  };
}

/** Checks user types, app access and row-level security once every app is known. */
export function validateAccessSettings(config: ProjectConfig): Result<void, CLIError> {
  const errors = validateAccessConfig(config);
  if (errors.length === 0) return Result.ok(undefined);
  return Result.err(new CLIError({ message: errors.join("\n") }));
}
