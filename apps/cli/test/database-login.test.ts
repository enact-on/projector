import { describe, expect, it } from "bun:test";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseEnv } from "node:util";

import { separateDatabaseLogin } from "../src/helpers/core/db-setup";
import type { ProjectConfig } from "../src/types";
import { SMOKE_DIR } from "./setup";

describe("database login for row-level security", () => {
  it("moves a provider's owner URL aside and gives the app its own login", async () => {
    const projectDir = join(SMOKE_DIR, "database-login");
    await rm(projectDir, { recursive: true, force: true });
    await mkdir(join(projectDir, "apps/server"), { recursive: true });
    const ownerUrl = "postgresql://neondb_owner:secret@ep-x.neon.tech/neondb?sslmode=require";
    await writeFile(
      join(projectDir, "apps/server/.env"),
      `CORS_ORIGIN=http://localhost:3001\nDATABASE_OWNER_URL=\nDATABASE_URL=${ownerUrl}\n`,
    );
    const config = { projectDir, backend: "hono" } as ProjectConfig;

    await separateDatabaseLogin(config);
    const env = parseEnv(await readFile(join(projectDir, "apps/server/.env"), "utf8"));
    expect(env.DATABASE_OWNER_URL).toBe(ownerUrl);
    const login = new URL(env.DATABASE_URL ?? "");
    expect(login.username).toBe("neondb_server");
    expect(login.password.length).toBeGreaterThanOrEqual(24);
    expect(login.host).toBe("ep-x.neon.tech");
    expect(login.search).toBe("?sslmode=require");

    // A second run keeps both.
    await separateDatabaseLogin(config);
    const again = parseEnv(await readFile(join(projectDir, "apps/server/.env"), "utf8"));
    expect(again).toEqual(env);
    await rm(projectDir, { recursive: true, force: true });
  });
});
