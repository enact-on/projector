import { describe, expect, it } from "bun:test";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { type AddressInfo, createServer } from "node:net";
import { join } from "node:path";

import { execa } from "execa";
import { parse } from "yaml";

import { setupHusky } from "../src/helpers/addons/addons-setup";
import { createVirtual } from "../src/index";
import { collectFiles, SMOKE_DIR } from "./setup";

type CreateOptions = Parameters<typeof createVirtual>[0];

/** What keeps the checks of a growing project fast and right (docs/tasks/faster-checks.md). */
const baseConfig = {
  projectName: "faster-checks",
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

describe("commit hooks", () => {
  for (const linter of ["eslint", "oxlint"] as const) {
    it(`runs ${linter} before the formatter, never beside it`, async () => {
      const files = await generate({ addons: ["turborepo", "lefthook", linter] });
      const { "pre-commit": hook } = parse(file(files, "lefthook.yml")) as {
        "pre-commit": { parallel?: boolean; jobs: { name: string; stage_fixed?: boolean }[] };
      };
      expect(hook.parallel ?? false).toBe(false);
      const writers = hook.jobs.filter((job) => job.stage_fixed).map((job) => job.name);
      expect(writers).toHaveLength(2);
      expect(writers[0]).toBe(linter);
    });
  }

  it("gives Biome only the staged files", async () => {
    const dir = join(SMOKE_DIR, "faster-checks-husky");
    await rm(dir, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "package.json"), "{}");
    await setupHusky(dir, "biome");
    const pkg = JSON.parse(await readFile(join(dir, "package.json"), "utf8")) as {
      "lint-staged": Record<string, string[]>;
    };
    // lint-staged appends the staged files, so a path of its own would add the rest.
    for (const command of Object.values(pkg["lint-staged"]).flat()) {
      expect(
        command
          .split(" ")
          .slice(2)
          .every((argument) => argument.startsWith("--")),
      ).toBe(true);
    }
  });
});

describe("type checks", () => {
  type Turbo = {
    tasks: Record<string, { inputs?: string[]; outputs?: string[] }>;
    globalDependencies?: string[];
  };

  it("declares outputs only for the packages that write declarations", async () => {
    const files = await generate();
    const { tasks } = JSON.parse(file(files, "turbo.json")) as Turbo;
    expect(tasks["check-types"]?.outputs).toBeUndefined();
    const emitting = Object.keys(tasks).filter((name) => name.endsWith("#check-types"));
    expect(emitting.sort()).toEqual(
      ["api", "auth", "db"].map((name) => `@faster-checks/${name}#check-types`),
    );
    for (const name of emitting) expect(tasks[name]?.outputs).toEqual(["dist/**"]);
  });

  it("keeps their cache when a .env file changes, but not the build's", async () => {
    const files = await generate();
    const turbo = JSON.parse(file(files, "turbo.json")) as Turbo;
    expect(turbo.globalDependencies ?? []).toEqual([]);
    expect(turbo.tasks["check-types"]?.inputs).toBeUndefined();
    expect(turbo.tasks.build?.inputs).toContain("$TURBO_ROOT$/apps/*/.env*");
  });

  for (const frontend of ["tanstack-router", "tanstack-start"] as const) {
    it(`needs no build for ${frontend}'s route tree`, async () => {
      const files = await generate({ frontend: [frontend] });
      const { scripts } = JSON.parse(file(files, "apps/web/package.json")) as {
        scripts: Record<string, string>;
      };
      expect(scripts["check-types"]).not.toContain("build &&");
      expect(scripts["check-types"]).toContain("node scripts/generate-routes.mjs && tsc");
      expect(files.has("apps/web/scripts/generate-routes.mjs")).toBe(true);
    });
  }
});

describe("check:setup", () => {
  it("passes on a prepared machine and names each part that is taken away", async () => {
    const files = await generate();
    const dir = join(SMOKE_DIR, "faster-checks-setup");
    await rm(dir, { recursive: true, force: true });
    for (const folder of ["scripts", "apps/server", "node_modules"]) {
      await mkdir(join(dir, folder), { recursive: true });
    }
    await writeFile(join(dir, "scripts/check-setup.ts"), file(files, "scripts/check-setup.ts"));
    // The version this test runs with; the generated one can be newer than the machine's.
    await writeFile(join(dir, "package.json"), JSON.stringify({ type: "module" }));
    await writeFile(join(dir, "apps/server/.env.example"), "DATABASE_URL=\nCORS_ORIGIN=\n");

    const database = createServer((socket) => socket.end());
    await new Promise<void>((done) => database.listen(0, "127.0.0.1", done));
    const { port } = database.address() as AddressInfo;
    const url = `postgresql://user:secret@127.0.0.1:${port}/app`;
    const env = `DATABASE_URL=${url}\nCORS_ORIGIN=http://localhost:3001\n`;
    const envFile = join(dir, "apps/server/.env");
    const check = (shell: Record<string, string | undefined> = {}) =>
      execa("node", ["scripts/check-setup.ts"], {
        cwd: dir,
        all: true,
        reject: false,
        env: { DATABASE_URL: undefined, CORS_ORIGIN: undefined, ...shell },
      });

    try {
      await writeFile(envFile, env);
      const ready = await check();
      expect(ready.exitCode, ready.all).toBe(0);

      const foreign = await check({ DATABASE_URL: "postgresql://other:hidden@db.test/other" });
      expect(foreign.exitCode).toBe(0);
      expect(foreign.all).toContain("this shell sets DATABASE_URL");
      expect(foreign.all).not.toContain("hidden");

      await writeFile(envFile, `DATABASE_URL=${url}\n`);
      const incomplete = await check();
      expect(incomplete.exitCode).toBe(1);
      expect(incomplete.all).toContain("apps/server/.env lacks CORS_ORIGIN");

      await rm(envFile);
      expect((await check()).all).toContain("apps/server/.env is missing");
      await writeFile(envFile, env);

      await rm(join(dir, "node_modules"), { recursive: true });
      expect((await check()).all).toContain("the dependencies are not installed");

      await new Promise((done) => database.close(done));
      const stopped = await check();
      expect(stopped.exitCode).toBe(1);
      expect(stopped.all).toContain(`no database answers at 127.0.0.1:${port}`);
      expect(stopped.all).not.toContain("secret");
    } finally {
      database.close();
    }
  });
});
