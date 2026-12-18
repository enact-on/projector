import { NATIVE_FRONTENDS } from "./compatibility";
import { UserRoleNameSchema } from "./schemas";
import type { ProjectConfig, UserRole } from "./types";

/** The user type with full admin rights; every other type is a non-admin role. */
export const ADMIN_USER_ROLE = "admin";

/** User types a project gets when the admin plugin is on and none were chosen. */
export const DEFAULT_USER_ROLES: readonly UserRole[] = [
  { name: ADMIN_USER_ROLE },
  { name: "user" },
];

/** The client app for the first web frontend and the first native frontend. */
export const PRIMARY_WEB_APP = "web";
export const PRIMARY_NATIVE_APP = "native";

type AccessConfig = Pick<
  ProjectConfig,
  | "auth"
  | "addons"
  | "frontend"
  | "extraApps"
  | "orm"
  | "database"
  | "dbSetup"
  | "api"
  | "userRoles"
  | "rls"
  | "separateSessions"
  | "backend"
  | "runtime"
  | "serverDeploy"
  | "portless"
>;

export type ParseUserRoleNamesResult = { ok: true; value: string[] } | { ok: false; error: string };

/** Parses a comma-separated list of user types, such as `admin, user, vendor`. */
export function parseUserRoleNames(input: string): ParseUserRoleNamesResult {
  const names = input
    .split(",")
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean);
  if (names.length === 0) return { ok: true, value: [] };
  for (const name of names) {
    const parsed = UserRoleNameSchema.safeParse(name);
    if (!parsed.success) {
      return { ok: false, error: `"${name}": ${parsed.error.issues[0]?.message ?? "invalid"}` };
    }
  }
  const duplicate = names.find((name, index) => names.indexOf(name) !== index);
  if (duplicate !== undefined) return { ok: false, error: `"${duplicate}" is listed twice` };
  if (!names.includes(ADMIN_USER_ROLE)) {
    return {
      ok: false,
      error: `Include "${ADMIN_USER_ROLE}"; it is the only type with admin rights`,
    };
  }
  if (names.length === 1) {
    return { ok: false, error: "Add at least one non-admin type, such as `user`" };
  }
  return { ok: true, value: names };
}

/**
 * Apps people sign in to: `web` and `native` for the first web and native
 * frontends, then each extra frontend or mobile app by name. Backends are not
 * client apps.
 */
export function getClientApps(config: Pick<ProjectConfig, "frontend" | "extraApps">): string[] {
  const apps: string[] = [];
  if (
    config.frontend.some((frontend) => frontend !== "none" && !NATIVE_FRONTENDS.includes(frontend))
  ) {
    apps.push(PRIMARY_WEB_APP);
  }
  if (config.frontend.some((frontend) => NATIVE_FRONTENDS.includes(frontend))) {
    apps.push(PRIMARY_NATIVE_APP);
  }
  for (const app of config.extraApps ?? []) {
    if (app.kind !== "backend") apps.push(app.name);
  }
  return apps;
}

/** Whether the project stores user types: Better Auth with the admin plugin. */
export function usesUserRoles(config: Pick<ProjectConfig, "auth" | "addons">): boolean {
  return config.auth === "better-auth" && config.addons.includes("auth-admin");
}

/** The project's user types, or none when it has no admin plugin. */
export function resolveUserRoles(
  config: Pick<ProjectConfig, "auth" | "addons" | "userRoles">,
): UserRole[] {
  if (!usesUserRoles(config)) return [];
  return [...(config.userRoles ?? DEFAULT_USER_ROLES)];
}

/** The role new sign-ups get: the first non-admin user type. */
export function getDefaultUserRole(roles: readonly UserRole[]): string {
  return roles.find((role) => role.name !== ADMIN_USER_ROLE)?.name ?? "user";
}

/** Client apps a user type can sign in to. Admins can use every app. */
export function getRoleApps(
  role: UserRole,
  config: Pick<ProjectConfig, "frontend" | "extraApps">,
): string[] {
  const apps = getClientApps(config);
  if (role.name === ADMIN_USER_ROLE || role.apps === undefined) return apps;
  return apps.filter((app) => role.apps?.includes(app));
}

/**
 * Whether some user type is kept out of some app, so the server has to check
 * which app each request comes from.
 */
export function restrictsAppAccess(config: AccessConfig): boolean {
  const apps = getClientApps(config);
  if (apps.length < 2) return false;
  return resolveUserRoles(config).some((role) => getRoleApps(role, config).length < apps.length);
}

/** Why the stack cannot use Postgres row-level security, or undefined when it can. */
export function getRlsIssue(config: AccessConfig): string | undefined {
  if (config.orm !== "drizzle" || config.database !== "postgres") {
    return "Row-level security needs Drizzle with Postgres";
  }
  if (config.auth !== "better-auth" || !config.addons.includes("auth-organization")) {
    return "Row-level security scopes data to organizations; it needs Better Auth with the auth-organization addon";
  }
  if (config.dbSetup === "aurora") {
    return "Row-level security needs a Postgres connection with transactions; the Aurora Data API setup is not supported";
  }
  if (config.api === "none") {
    return "Row-level security applies inside API procedures; choose tRPC or oRPC";
  }
  return undefined;
}

/** Better Auth's routes for a client app: `/api/auth` for the first web app, else its own. */
export function appSignInPath(app: string): string {
  return app === PRIMARY_WEB_APP ? "/api/auth" : `/api/${app}-auth`;
}

/** Why the stack cannot give each client app its own sign-in, or undefined when it can. */
export function getSeparateSessionsIssue(config: AccessConfig): string | undefined {
  if (config.auth !== "better-auth") return "Separate sign-in per app needs Better Auth";
  if (
    config.backend !== "hono" ||
    (config.runtime !== "bun" && config.runtime !== "node") ||
    (config.serverDeploy !== "none" && config.serverDeploy !== "docker")
  ) {
    return "Separate sign-in per app is generated for a Hono server on Bun or Node (deployed with Docker or not) so far";
  }
  if (config.portless) {
    return "Separate sign-in per app maps each app by its origin in APP_ORIGINS; leave out --portless";
  }
  const hasNative =
    config.frontend.some((frontend) => NATIVE_FRONTENDS.includes(frontend)) ||
    (config.extraApps ?? []).some((app) => app.kind === "mobile");
  if (hasNative) {
    return "Separate sign-in per app covers web apps so far; leave the native app out";
  }
  if (getClientApps(config).length < 2) {
    return "Separate sign-in per app needs a second web app (an extra frontend in --apps)";
  }
  return undefined;
}

/** Problems with the user types, app access and row-level security settings. */
export function validateAccessConfig(config: AccessConfig): string[] {
  const errors: string[] = [];
  const roles = config.userRoles;
  if (roles !== undefined) {
    if (config.auth !== "better-auth") {
      errors.push("User types need Better Auth (--auth better-auth)");
    } else if (!config.addons.includes("auth-admin")) {
      errors.push("User types are Better Auth admin plugin roles; add the auth-admin addon");
    }
    const parsed = parseUserRoleNames(roles.map((role) => role.name).join(","));
    if (!parsed.ok) errors.push(`User types: ${parsed.error}`);

    const apps = getClientApps(config);
    for (const role of roles) {
      if (role.profileTable && config.orm !== "drizzle") {
        errors.push(`User type "${role.name}": profile tables are generated for Drizzle only`);
      }
      if (role.apps === undefined) continue;
      if (role.name === ADMIN_USER_ROLE) {
        errors.push(`User type "${ADMIN_USER_ROLE}" can always use every app; leave its apps out`);
        continue;
      }
      for (const app of role.apps) {
        if (!apps.includes(app)) {
          errors.push(
            `User type "${role.name}": no client app named "${app}" (apps: ${apps.join(", ") || "none"})`,
          );
        }
      }
    }
  }
  if (config.rls) {
    const issue = getRlsIssue(config);
    if (issue !== undefined) errors.push(issue);
  }
  if (config.separateSessions) {
    const issue = getSeparateSessionsIssue(config);
    if (issue !== undefined) errors.push(issue);
  }
  return errors;
}
