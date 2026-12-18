import {
  ADMIN_USER_ROLE,
  DEFAULT_USER_ROLES,
  getClientApps,
  getRlsIssue,
  getSeparateSessionsIssue,
  parseUserRoleNames,
  type UserRole,
} from "@better-t-stack/types";
import { log, text } from "@clack/prompts";
import pc from "picocolors";

import type { ProjectConfig } from "../types";
import { UserCancelledError } from "../utils/errors";
import { isCancel, isGoBack, navigableConfirm, navigableMultiselect } from "./navigable";

function cancelled(): never {
  throw new UserCancelledError({ message: "Operation cancelled" });
}

const DEFAULT_ROLE_LIST = DEFAULT_USER_ROLES.map((role) => role.name).join(",");

/** Types the admin plugin needs; an empty answer or "none" keeps the plugin's defaults. */
async function promptRoleNames(config: ProjectConfig): Promise<string[] | undefined> {
  const response = await text({
    message: `Which user types do you need? (comma-separated; "${ADMIN_USER_ROLE}" has admin rights, the others do not)`,
    placeholder: DEFAULT_ROLE_LIST,
    defaultValue: config.addons.includes("auth-admin") ? DEFAULT_ROLE_LIST : "none",
    validate: (value) => {
      const answer = String(value ?? "").trim();
      if (answer === "" || answer.toLowerCase() === "none") return undefined;
      const parsed = parseUserRoleNames(answer);
      return parsed.ok ? undefined : parsed.error;
    },
  });
  if (isCancel(response)) cancelled();
  const answer = String(response).trim();
  if (answer === "" || answer.toLowerCase() === "none") return undefined;
  const parsed = parseUserRoleNames(answer);
  return parsed.ok ? parsed.value : undefined;
}

async function promptProfileTables(names: readonly string[]): Promise<Set<string> | symbol> {
  const selected = await navigableMultiselect<string>({
    message: "Which user types need their own profile table? (one row per user, linked to user)",
    options: names.map((name) => ({ value: name, label: name, hint: `${name}_profile` })),
    initialValues: [],
    required: false,
  });
  if (isCancel(selected)) cancelled();
  if (isGoBack(selected)) return selected;
  return new Set(selected);
}

async function promptRoleApps(
  name: string,
  apps: readonly string[],
  previous: readonly string[] | undefined,
): Promise<string[] | symbol> {
  const selected = await navigableMultiselect<string>({
    message: `Which apps can "${name}" users sign in to?`,
    options: apps.map((app) => ({ value: app, label: app })),
    initialValues: [...(previous ?? apps)],
    required: true,
  });
  if (isCancel(selected)) cancelled();
  return selected;
}

/**
 * After the apps are known: the user types (Better Auth admin plugin roles),
 * a profile table per type, which apps each type can use, and Postgres
 * row-level security. Flags that were passed skip their question.
 */
export async function promptAccess(config: ProjectConfig): Promise<ProjectConfig> {
  if (config.auth !== "better-auth") return config;
  let current = config;

  if (current.userRoles === undefined) {
    const names = await promptRoleNames(current);
    if (names !== undefined) {
      const roles: UserRole[] = names.map((name) => ({ name }));

      if (current.orm === "drizzle" && current.database !== "none") {
        const tables = await promptProfileTables(names);
        if (!isGoBack(tables) && tables instanceof Set) {
          for (const role of roles) if (tables.has(role.name)) role.profileTable = true;
        }
      }

      const apps = getClientApps(current);
      if (apps.length > 1) {
        const regular = roles.filter((role) => role.name !== ADMIN_USER_ROLE);
        for (let index = 0; index < regular.length;) {
          const role = regular[index];
          if (role === undefined) break;
          const selected = await promptRoleApps(role.name, apps, role.apps);
          if (isGoBack(selected)) {
            index = Math.max(0, index - 1);
            continue;
          }
          if (Array.isArray(selected) && selected.length < apps.length) role.apps = selected;
          else delete role.apps;
          index++;
        }
      }

      if (!current.addons.includes("auth-admin")) {
        log.info(pc.dim("Added auth-admin: user types are Better Auth admin plugin roles."));
        current = {
          ...current,
          addons: [...current.addons.filter((addon) => addon !== "none"), "auth-admin"],
        };
      }
      current = { ...current, userRoles: roles };
    }
  }

  if (current.rls === undefined && getRlsIssue(current) === undefined) {
    const rls = await navigableConfirm({
      message:
        "Turn on Postgres row-level security? (organization data is filtered by the database too)",
      initialValue: true,
    });
    if (isCancel(rls)) cancelled();
    if (rls === true) current = { ...current, rls: true };
  }

  if (current.separateSessions === undefined && getSeparateSessionsIssue(current) === undefined) {
    const separate = await navigableConfirm({
      message: "Give each web app its own sign-in? (a session from one app never opens another)",
      initialValue: false,
    });
    if (isCancel(separate)) cancelled();
    if (separate === true) current = { ...current, separateSessions: true };
  }

  return current;
}
