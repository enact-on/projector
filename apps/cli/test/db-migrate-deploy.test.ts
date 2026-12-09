import { describe, expect, it } from "bun:test";

import { createVirtual } from "../src/index";
import { collectFiles } from "./setup";

type CreateOptions = Parameters<typeof createVirtual>[0];

async function generate(orm: "drizzle" | "prisma") {
  const result = await createVirtual({
    projectName: "db-deploy",
    packageManager: "bun",
    install: false,
    git: false,
    payments: "none",
    examples: ["none"],
    addons: ["turborepo"],
    frontend: ["tanstack-router"],
    backend: "hono",
    runtime: "bun",
    api: "none",
    auth: "none",
    database: "postgres",
    orm,
    dbSetup: "none",
    webDeploy: "none",
    serverDeploy: "none",
  } as CreateOptions);
  if (result.isErr()) throw result.error;
  const files = collectFiles(result.value.root, result.value.root.path);
  const json = (path: string) => JSON.parse(files.get(path) ?? "null");
  return {
    rootScripts: json("package.json").scripts as Record<string, string>,
    dbScripts: json("packages/db/package.json").scripts as Record<string, string>,
    tasks: json("turbo.json").tasks as Record<string, { interactive?: boolean }>,
  };
}

describe("db:migrate:deploy", () => {
  for (const orm of ["drizzle", "prisma"] as const) {
    it(`runs committed migrations without a terminal (${orm})`, async () => {
      const { rootScripts, dbScripts, tasks } = await generate(orm);

      expect(dbScripts["db:migrate:deploy"]).toBeDefined();
      expect(rootScripts["db:migrate:deploy"]).toContain("db:migrate:deploy");
      // Turbo refuses interactive tasks without a terminal, as in CI.
      expect(tasks["db:migrate:deploy"]).toEqual({ cache: false });
      // Local commands keep their prompts.
      expect(tasks["db:push"]?.interactive).toBe(true);
      expect(tasks["db:migrate"]?.interactive).toBe(true);
    });
  }
});
