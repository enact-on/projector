import { randomBytes } from "node:crypto";

/**
 * Row-level security projects connect each process as its own Postgres login (`DATABASE_URL`)
 * and run migrations and `db:rls` as the owner (`DATABASE_OWNER_URL`). The login is named after
 * the database and the app, so projects sharing a cluster keep their logins apart, and its URL
 * is the owner's with the login's name and password. `scripts/bootstrap.ts` repeats this rule.
 */
export const DATABASE_OWNER_KEY = "DATABASE_OWNER_URL";

/** `my-app` + `apps/server` -> `my_app_server`, within Postgres' 63-character limit. */
export function databaseLoginName(database: string, app: string): string {
  const name = (value: string) => value.toLowerCase().replaceAll(/[^a-z0-9_]/gu, "_");
  const suffix = `_${name(app.replace(/^apps\//u, ""))}`;
  const prefix = name(database).replace(/^(?=[0-9])/u, "_");
  return `${prefix.slice(0, 63 - suffix.length)}${suffix}`;
}

/** The login's URL: the owner's host, port, database and options with the login's credentials. */
export function databaseLoginUrl(
  ownerUrl: string,
  app: string,
  password = randomBytes(24).toString("base64url"),
): string {
  const url = new URL(ownerUrl);
  url.username = databaseLoginName(decodeURIComponent(url.pathname.slice(1)) || "postgres", app);
  url.password = password;
  return url.toString();
}

/** Whether the project separates the app's database login from the owner (`--rls`). */
export function usesDatabaseLogin(config: {
  rls?: boolean;
  database: string;
  orm: string;
}): boolean {
  return config.rls === true && config.database === "postgres" && config.orm === "drizzle";
}

/** The app whose `.env` holds the database settings. */
export function databaseEnvApp(config: { backend: string }): string {
  return config.backend === "self" ? "apps/web" : "apps/server";
}
