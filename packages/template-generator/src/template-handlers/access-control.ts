import {
  ADMIN_USER_ROLE,
  getClientApps,
  getDefaultUserRole,
  getRoleApps,
  resolveUserRoles,
  type ProjectConfig,
  type UserRole,
} from "@better-t-stack/types";

import type { VirtualFileSystem } from "../core/virtual-fs";

export const PERMISSIONS_FILE = "packages/auth/src/permissions.ts";
export const PROFILES_SCHEMA_FILE = "packages/db/src/schema/profiles.ts";

type AccessControlConfig = Pick<
  ProjectConfig,
  "auth" | "addons" | "frontend" | "extraApps" | "userRoles" | "orm" | "database"
>;

/** Whether the project gets packages/auth/src/permissions.ts. */
export function usesPermissions(config: Pick<ProjectConfig, "auth" | "addons">): boolean {
  return (
    config.auth === "better-auth" &&
    (config.addons.includes("auth-admin") || config.addons.includes("auth-organization"))
  );
}

/** User types that asked for a profile table, when the ORM can generate one. */
export function getProfileTableRoles(config: AccessControlConfig): UserRole[] {
  if (config.orm !== "drizzle" || config.database === "none") return [];
  return resolveUserRoles(config).filter((role) => role.profileTable === true);
}

function camelCase(snake: string): string {
  return snake.replace(/_([a-z0-9])/g, (_match, letter: string) => letter.toUpperCase());
}

function quoted(values: readonly string[]): string {
  return values.map((value) => JSON.stringify(value)).join(", ");
}

function renderPlatformSection(config: AccessControlConfig): string[] {
  const roles = resolveUserRoles(config);
  const apps = getClientApps(config);
  const hasApps = apps.length > 0;
  const lines = [
    "/** Apps people sign in to: `web` and `native` are the first web and mobile apps. */",
    `export const APPS = [${quoted(apps)}] as const;`,
    "export type AppName = (typeof APPS)[number];",
    "",
    "/** Platform permissions: the admin plugin's own, plus the apps each user type can use. */",
    hasApps
      ? "export const platformAc = createAccessControl({ ...adminStatements, app: APPS });"
      : "export const platformAc = createAccessControl({ ...adminStatements });",
    "",
    `/** User types. "${ADMIN_USER_ROLE}" has the admin plugin's full rights; the others are regular users. */`,
    `export const USER_ROLES = [${quoted(roles.map((role) => role.name))}] as const;`,
    "export type UserRole = (typeof USER_ROLES)[number];",
    `export const ADMIN_ROLES = [${quoted([ADMIN_USER_ROLE])}] as const satisfies readonly UserRole[];`,
    "/** The type every new sign-up gets; promote users from the admin plugin. */",
    `export const DEFAULT_USER_ROLE: UserRole = ${JSON.stringify(getDefaultUserRole(roles))};`,
    "",
    "export const platformRoles = {",
  ];
  for (const role of roles) {
    const base = role.name === ADMIN_USER_ROLE ? "adminAc" : "userAc";
    const appList =
      role.name === ADMIN_USER_ROLE ? "[...APPS]" : `[${quoted(getRoleApps(role, config))}]`;
    const statements = hasApps
      ? `{ ...${base}.statements, app: ${appList} }`
      : `{ ...${base}.statements }`;
    lines.push(`  ${role.name}: platformAc.newRole(${statements}),`);
  }
  lines.push(
    "} satisfies Record<UserRole, Role>;",
    "",
    'export type PlatformPermissions = Parameters<(typeof platformRoles)[UserRole]["authorize"]>[0];',
    "",
    "function isUserRole(name: string): name is UserRole {",
    "  return (USER_ROLES as readonly string[]).includes(name);",
    "}",
    "",
    "/** Whether one of the user's comma-separated roles grants every permission listed. */",
    "export function hasPlatformPermission(",
    "  role: string | null | undefined,",
    "  permissions: PlatformPermissions,",
    "): boolean {",
    "  return roleNames(role).some(",
    "    (name) => isUserRole(name) && platformRoles[name].authorize(permissions).success,",
    "  );",
    "}",
  );
  if (hasApps) {
    lines.push(
      "",
      "/** Whether a user with this role may sign in to the app. */",
      "export function canUseApp(role: string | null | undefined, app: AppName): boolean {",
      "  return hasPlatformPermission(role, { app: [app] });",
      "}",
    );
  }
  return lines;
}

function renderOrganizationSection(config: AccessControlConfig): string[] {
  const hasProjects = config.addons.includes("example-feature");
  const manageProjects = hasProjects ? ', project: ["create", "update", "delete"]' : "";
  const editProjects = hasProjects ? ', project: ["create", "update"]' : "";
  return [
    "/**",
    " * Organization permissions: Better Auth's own (organization, member, invitation,",
    " * team, ac) plus the app's resources. Add a resource here, then grant it per role.",
    " */",
    "export const organizationAc = createAccessControl({",
    "  ...organizationStatements,",
    '  billing: ["view", "manage"],',
    ...(hasProjects ? ['  project: ["create", "update", "delete"],'] : []),
    "} as const);",
    "",
    "export const organizationRoles = {",
    `  owner: organizationAc.newRole({ ...ownerAc.statements, billing: ["view", "manage"]${manageProjects} }),`,
    `  admin: organizationAc.newRole({ ...organizationAdminAc.statements, billing: ["view"]${manageProjects} }),`,
    `  member: organizationAc.newRole({ ...memberAc.statements${editProjects} }),`,
    "};",
    "export type OrganizationRole = keyof typeof organizationRoles;",
    "",
    "export type OrganizationPermissions = Parameters<",
    '  (typeof organizationRoles)[OrganizationRole]["authorize"]',
    ">[0];",
    "",
    "function isOrganizationRole(name: string): name is OrganizationRole {",
    "  return name in organizationRoles;",
    "}",
    "",
    "/** Whether one of the member's comma-separated roles grants every permission listed. */",
    "export function hasOrganizationPermission(",
    "  role: string | null | undefined,",
    "  permissions: OrganizationPermissions,",
    "): boolean {",
    "  return roleNames(role).some(",
    "    (name) => isOrganizationRole(name) && organizationRoles[name].authorize(permissions).success,",
    "  );",
    "}",
  ];
}

/** packages/auth/src/permissions.ts: roles and permissions for the admin and organization plugins. */
export function renderPermissions(config: AccessControlConfig): string {
  const admin = config.addons.includes("auth-admin");
  const organization = config.addons.includes("auth-organization");
  const lines = [
    `import { createAccessControl${admin ? ", type Role" : ""} } from "better-auth/plugins/access";`,
  ];
  if (admin) {
    lines.push(
      "import {",
      "  adminAc,",
      "  defaultStatements as adminStatements,",
      "  userAc,",
      '} from "better-auth/plugins/admin/access";',
    );
  }
  if (organization) {
    lines.push(
      "import {",
      "  adminAc as organizationAdminAc,",
      "  defaultStatements as organizationStatements,",
      "  memberAc,",
      "  ownerAc,",
      '} from "better-auth/plugins/organization/access";',
    );
  }
  lines.push(
    "",
    "/** Better Auth stores several roles as one comma-separated string. */",
    "function roleNames(role: string | null | undefined): string[] {",
    '  return (role ?? "")',
    '    .split(",")',
    "    .map((name) => name.trim())",
    "    .filter(Boolean);",
    "}",
  );
  if (admin) lines.push("", ...renderPlatformSection(config));
  if (organization) lines.push("", ...renderOrganizationSection(config));
  return `${lines.join("\n")}\n`;
}

type Dialect = "postgres" | "mysql" | "sqlite";

type ProfileTableTemplate = { imports: string; table: string; columns: string[] };

const PROFILE_TABLES = {
  postgres: {
    imports: 'import { pgTable, text, timestamp } from "drizzle-orm/pg-core";',
    table: "pgTable",
    columns: [
      '  id: text("id")',
      "    .primaryKey()",
      "    .$defaultFn(() => crypto.randomUUID()),",
      '  userId: text("user_id")',
      "    .notNull()",
      "    .unique()",
      '    .references(() => user.id, { onDelete: "cascade" }),',
      '  createdAt: timestamp("created_at").defaultNow().notNull(),',
      '  updatedAt: timestamp("updated_at")',
      "    .defaultNow()",
      "    .$onUpdate(() => new Date())",
      "    .notNull(),",
    ],
  },
  mysql: {
    imports: 'import { mysqlTable, timestamp, varchar } from "drizzle-orm/mysql-core";',
    table: "mysqlTable",
    columns: [
      '  id: varchar("id", { length: 36 })',
      "    .primaryKey()",
      "    .$defaultFn(() => crypto.randomUUID()),",
      '  userId: varchar("user_id", { length: 36 })',
      "    .notNull()",
      "    .unique()",
      '    .references(() => user.id, { onDelete: "cascade" }),',
      '  createdAt: timestamp("created_at", { fsp: 3 }).defaultNow().notNull(),',
      '  updatedAt: timestamp("updated_at", { fsp: 3 })',
      "    .defaultNow()",
      "    .$onUpdate(() => new Date())",
      "    .notNull(),",
    ],
  },
  sqlite: {
    imports: 'import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";',
    table: "sqliteTable",
    columns: [
      '  id: text("id")',
      "    .primaryKey()",
      "    .$defaultFn(() => crypto.randomUUID()),",
      '  userId: text("user_id")',
      "    .notNull()",
      "    .unique()",
      '    .references(() => user.id, { onDelete: "cascade" }),',
      '  createdAt: integer("created_at", { mode: "timestamp_ms" })',
      "    .$defaultFn(() => new Date())",
      "    .notNull(),",
      '  updatedAt: integer("updated_at", { mode: "timestamp_ms" })',
      "    .$defaultFn(() => new Date())",
      "    .$onUpdate(() => new Date())",
      "    .notNull(),",
    ],
  },
} satisfies Record<Dialect, ProfileTableTemplate>;

function getDialect(database: ProjectConfig["database"]): Dialect | undefined {
  if (database === "postgres" || database === "mysql" || database === "sqlite") return database;
  return undefined;
}

/** packages/db/src/schema/profiles.ts: one `<type>_profile` table per user type that asked for one. */
export function renderProfilesSchema(config: AccessControlConfig): string | undefined {
  const roles = getProfileTableRoles(config);
  const dialect = getDialect(config.database);
  if (roles.length === 0 || dialect === undefined) return undefined;
  const template: ProfileTableTemplate = PROFILE_TABLES[dialect];
  const lines = [
    template.imports,
    "",
    'import { user } from "./auth";',
    "",
    "/*",
    " * One profile row per user of a type: add the fields that type needs. Rows are",
    " * not created automatically; insert one when a user of that type signs up or is promoted.",
    " */",
  ];
  for (const role of roles) {
    lines.push(
      "",
      `export const ${camelCase(role.name)}Profile = ${template.table}(${JSON.stringify(`${role.name}_profile`)}, {`,
      ...template.columns,
      "});",
    );
  }
  return `${lines.join("\n")}\n`;
}

/** Writes the generated access-control files for the project's auth and database. */
export function processAccessControl(vfs: VirtualFileSystem, config: ProjectConfig): void {
  if (usesPermissions(config)) vfs.writeFile(PERMISSIONS_FILE, renderPermissions(config));
  const profiles = renderProfilesSchema(config);
  if (profiles !== undefined) vfs.writeFile(PROFILES_SCHEMA_FILE, profiles);
}
