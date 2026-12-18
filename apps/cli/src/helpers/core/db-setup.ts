/**
 * Database setup - CLI-only operations
 * Calls external database provider CLIs (turso, neon, prisma-postgres, etc.)
 * Dependencies are handled by the generator's db-deps processor
 */

import path from "node:path";
import { parseEnv } from "node:util";

import {
  DATABASE_OWNER_KEY,
  databaseEnvApp,
  databaseLoginUrl,
  usesDatabaseLogin,
} from "@better-t-stack/template-generator";
import { usesAlchemyManagedDatabase } from "@better-t-stack/types";
import { Result } from "better-result";
import fs from "fs-extra";

import type { DatabaseSetup, ProjectConfig } from "../../types";
import { addEnvVariablesToFile } from "../../utils/env-utils";
import { DatabaseSetupError, UserCancelledError } from "../../utils/errors";
import { shouldSkipExternalCommands } from "../../utils/external-commands";
import { runOptionalStep } from "../../utils/optional-step";
import { setupCloudflareD1 } from "../database-providers/d1-setup";
import { setupDockerCompose } from "../database-providers/docker-compose-setup";
import { setupMongoDBAtlas } from "../database-providers/mongodb-atlas-setup";
import { setupNeonPostgres } from "../database-providers/neon-setup";
import { setupPlanetScale } from "../database-providers/planetscale-setup";
import { setupPrismaPostgres } from "../database-providers/prisma-postgres-setup";
import { setupSupabase } from "../database-providers/supabase-setup";
import { setupTurso } from "../database-providers/turso-setup";
import {
  type DatabaseSetupCliOptions,
  mergeResolvedDbSetupOptions,
  resolveDbSetupMode,
} from "./db-setup-options";

/** The database each remote provider's setup step runs for (see `setupDatabase`). */
const PROVIDER_DATABASE = new Map<DatabaseSetup, ProjectConfig["database"]>([
  ["turso", "sqlite"],
  ["neon", "postgres"],
  ["prisma-postgres", "postgres"],
  ["supabase", "postgres"],
  ["mongodb-atlas", "mongodb"],
]);

/**
 * True when `setupDatabase` would ask how to provision the provider (automatic or manual):
 * a remote provider and no setup mode given. That prompt opens after the files are written,
 * so `create` checks this first.
 */
export function dbSetupWouldAskForMode(config: ProjectConfig): boolean {
  const { backend, database, dbSetup } = config;
  if (backend === "convex" || PROVIDER_DATABASE.get(dbSetup) !== database) return false;
  if (usesAlchemyManagedDatabase(config)) return false;
  if (resolveDbSetupMode(dbSetup, { dbSetupOptions: config.dbSetupOptions })) return false;
  // Without external commands, Neon writes the manual setup without asking.
  return !(dbSetup === "neon" && shouldSkipExternalCommands());
}

export async function setupDatabase(
  config: ProjectConfig,
  cliInput?: DatabaseSetupCliOptions,
): Promise<void> {
  const { database, dbSetup, backend, projectDir } = config;

  if (backend === "convex" || database === "none") {
    // Clean up server db dir if not using convex
    if (backend !== "convex") {
      const serverDbDir = path.join(projectDir, "apps/server/src/db");
      if (await fs.pathExists(serverDbDir)) {
        await fs.remove(serverDbDir);
      }
    }
    return;
  }

  const dbPackageDir = path.join(projectDir, "packages/db");
  if (!(await fs.pathExists(dbPackageDir))) {
    return;
  }

  // Alchemy owns provisioning and runtime credentials when the database
  // consumer itself deploys through an Alchemy provider.
  if (usesAlchemyManagedDatabase(config)) {
    return;
  }

  const runSetup = <T>(
    setupFn: () => Promise<Result<T, DatabaseSetupError | UserCancelledError>>,
  ) => runOptionalStep(setupFn, "Database setup cancelled. Configure the connection manually.");

  const resolvedCliInput: DatabaseSetupCliOptions = {
    ...cliInput,
    dbSetupOptions: mergeResolvedDbSetupOptions(dbSetup, config.dbSetupOptions, cliInput),
  };

  // Call external database provider CLIs
  if (dbSetup === "docker") {
    await runSetup(() => setupDockerCompose(config));
  } else if (database === "sqlite" && dbSetup === "turso") {
    await runSetup(() => setupTurso(config, resolvedCliInput));
  } else if (database === "sqlite" && dbSetup === "d1") {
    await runSetup(() => setupCloudflareD1(config));
  } else if (database === "postgres") {
    if (dbSetup === "prisma-postgres") {
      await runSetup(() => setupPrismaPostgres(config, resolvedCliInput));
    } else if (dbSetup === "neon") {
      await runSetup(() => setupNeonPostgres(config, resolvedCliInput));
    } else if (dbSetup === "planetscale") {
      await runSetup(() => setupPlanetScale(config));
    } else if (dbSetup === "supabase") {
      await runSetup(() => setupSupabase(config, resolvedCliInput));
    }
  } else if (database === "mysql" && dbSetup === "planetscale") {
    await runSetup(() => setupPlanetScale(config));
  } else if (database === "mongodb" && dbSetup === "mongodb-atlas") {
    await runSetup(() => setupMongoDBAtlas(config, resolvedCliInput));
  }
  if (usesDatabaseLogin(config)) await separateDatabaseLogin(config);
}

/**
 * Row-level security: the providers above write the owner's connection to DATABASE_URL. It moves
 * to DATABASE_OWNER_URL, which migrations use, and DATABASE_URL becomes the app's own login on the
 * same database, which `db:push` creates.
 */
export async function separateDatabaseLogin(config: ProjectConfig): Promise<void> {
  const app = databaseEnvApp(config);
  const envPath = path.join(config.projectDir, app, ".env");
  if (!(await fs.pathExists(envPath))) return;
  const env = parseEnv(await fs.readFile(envPath, "utf8"));
  const ownerUrl = env.DATABASE_URL;
  if (!ownerUrl || env[DATABASE_OWNER_KEY] || !URL.canParse(ownerUrl)) return;
  await addEnvVariablesToFile(envPath, [
    { key: DATABASE_OWNER_KEY, value: ownerUrl },
    { key: "DATABASE_URL", value: databaseLoginUrl(ownerUrl, app) },
  ]);
}
