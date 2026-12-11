import { describe, expect, it } from "bun:test";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parseEnv } from "node:util";

import { execa } from "execa";

import { createVirtual } from "../src/index";
import { collectFiles, SMOKE_DIR } from "./setup";

type CreateOptions = Parameters<typeof createVirtual>[0];

const baseConfig = {
  projectName: "bootstrap-test",
  packageManager: "pnpm",
  install: false,
  git: false,
  payments: "none",
  auth: "better-auth",
  api: "orpc",
  database: "postgres",
  orm: "drizzle",
  dbSetup: "none",
  webDeploy: "none",
  serverDeploy: "none",
  frontend: ["tanstack-router"],
  backend: "hono",
  runtime: "node",
  addons: ["turborepo"],
} satisfies Partial<CreateOptions>;

async function generate(overrides: Partial<CreateOptions> = {}) {
  const result = await createVirtual({ ...baseConfig, ...overrides } as CreateOptions);
  if (result.isErr()) throw result.error;
  return collectFiles(result.value.root, result.value.root.path);
}

function file(files: Map<string, string>, path: string) {
  const content = files.get(path);
  if (content === undefined) throw new Error(`Missing ${path}`);
  return content;
}

function scripts(files: Map<string, string>) {
  return (JSON.parse(file(files, "package.json")) as { scripts?: Record<string, string> }).scripts;
}

describe("bootstrap script", () => {
  it("fills local defaults, generates the auth secret and sets Postgres to UTC", async () => {
    const files = await generate();
    expect(scripts(files)?.bootstrap).toBe("node scripts/bootstrap.ts");
    const script = file(files, "scripts/bootstrap.ts");
    const serverEnv = parseEnv(file(files, "apps/server/.env"));
    expect(script).toContain(`CORS_ORIGIN: ${JSON.stringify(serverEnv.CORS_ORIGIN)}`);
    expect(script).toContain(`DATABASE_URL: ${JSON.stringify(serverEnv.DATABASE_URL)}`);
    // Each clone gets its own secret; the generated one is never shipped in the script.
    expect(serverEnv.BETTER_AUTH_SECRET).toBeTruthy();
    expect(script).not.toContain(serverEnv.BETTER_AUTH_SECRET ?? "");
    expect(script).toContain("ALTER DATABASE %I SET timezone TO %L");
    // The root db:push goes through turbo's interactive task; the script runs the package's own.
    expect(script).toContain("run db:push`, dbDir");
    expect(script).not.toContain("__LOCAL_DEFAULTS__");
    const readme = file(files, "README.md");
    expect(readme).toContain("pnpm run bootstrap [database-url]");
    expect(readme).toContain("sets the database time zone to UTC");
  });

  it("passes the database URL through npm's argument separator", async () => {
    const files = await generate({ packageManager: "npm" });
    expect(file(files, "README.md")).toContain("npm run bootstrap -- [database-url]");
    expect(file(files, "scripts/bootstrap.ts")).toContain("npm run bootstrap -- [database-url]");
  });

  it("skips the time zone step for other databases and runs with Bun on Bun projects", async () => {
    const files = await generate({ database: "sqlite", packageManager: "bun", runtime: "bun" });
    expect(scripts(files)?.bootstrap).toBe("bun scripts/bootstrap.ts");
    const script = file(files, "scripts/bootstrap.ts");
    expect(script).not.toContain("ALTER DATABASE");
    expect(script).not.toContain("node:module");
    expect(file(files, "README.md")).not.toContain("time zone");
  });

  it("is left out where the environment is loaded another way", async () => {
    for (const overrides of [
      { addons: ["turborepo", "varlock"] },
      {
        backend: "convex",
        runtime: "none",
        database: "none",
        orm: "none",
        api: "none",
        auth: "none",
      },
    ] satisfies Partial<CreateOptions>[]) {
      const files = await generate(overrides);
      expect(files.has("scripts/bootstrap.ts")).toBe(false);
      expect(scripts(files)?.bootstrap).toBeUndefined();
      expect(file(files, "README.md")).not.toContain("run bootstrap");
    }
  });

  it("creates missing .env files from the examples and keeps existing ones", async () => {
    const files = await generate({
      packageManager: "bun",
      runtime: "bun",
      database: "none",
      orm: "none",
      auth: "none",
    });
    const dir = join(SMOKE_DIR, "bootstrap-env");
    await rm(dir, { recursive: true, force: true });
    for (const [path, content] of files) {
      await mkdir(dirname(join(dir, path)), { recursive: true });
      await writeFile(join(dir, path), content);
    }
    const envPaths = ["apps/server/.env", "apps/web/.env"];
    for (const path of envPaths) await rm(join(dir, path));

    const run = () => execa("bun", ["scripts/bootstrap.ts"], { cwd: dir });
    expect((await run()).stdout).toContain("apps/server/.env: created");
    for (const path of envPaths) {
      expect(parseEnv(await readFile(join(dir, path), "utf8"))).toEqual(
        parseEnv(file(files, path)),
      );
    }

    await writeFile(join(dir, "apps/web/.env"), "VITE_SERVER_URL=http://localhost:4000\n");
    expect((await run()).stdout).toContain("apps/web/.env: kept");
    expect(await readFile(join(dir, "apps/web/.env"), "utf8")).toBe(
      "VITE_SERVER_URL=http://localhost:4000\n",
    );
  });
});
