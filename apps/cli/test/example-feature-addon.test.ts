import { describe, expect, it } from "bun:test";
import { join } from "node:path";

import fs from "fs-extra";

import { add, create, createVirtual } from "../src/index";
import { collectFiles, SMOKE_DIR } from "./setup";

type CreateOptions = Parameters<typeof createVirtual>[0];
type PackageJson = {
  scripts?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

const baseConfig = {
  projectName: "example-feature",
  packageManager: "bun",
  install: false,
  git: false,
  payments: "none",
  auth: "better-auth",
  backend: "hono",
  runtime: "bun",
  api: "orpc",
  database: "postgres",
  orm: "drizzle",
  dbSetup: "none",
  webDeploy: "none",
  serverDeploy: "none",
  frontend: ["next"],
  addons: ["auth-organization", "example-feature"],
} satisfies Partial<CreateOptions>;

async function generate(overrides: Partial<CreateOptions> = {}) {
  const result = await createVirtual({ ...baseConfig, ...overrides } as CreateOptions);
  if (result.isErr()) throw result.error;
  return collectFiles(result.value.root, result.value.root.path);
}

function readJson<T>(files: Map<string, string>, path: string): T {
  const content = files.get(path);
  if (content === undefined) throw new Error(`missing ${path}`);
  return JSON.parse(content) as T;
}

/** Creates a project on disk; `stack` names its apps and addons. */
async function createProject(name: string, stack: Parameters<typeof create>[1]) {
  const projectDir = join(SMOKE_DIR, name);
  await fs.remove(projectDir);
  const {
    projectName: _name,
    frontend: _web,
    backend: _api,
    runtime: _runtime,
    ...rest
  } = baseConfig;
  const result = await create(projectDir, {
    ...rest,
    ...stack,
    directoryConflict: "overwrite",
    disableAnalytics: true,
  } as Parameters<typeof create>[1]);
  if (result.isErr()) throw result.error;
  return projectDir;
}

const PROJECT_LIST = "apps/web/src/components/projects/project-list.tsx";
const ROUTER_TEST = "packages/api/src/routers/projects.test.ts";
const CATALOG = "packages/i18n/locales/en/common.json";

describe("example-feature addon", () => {
  it("wires the router, schema, permissions and seed", async () => {
    const files = await generate();

    expect(files.get("packages/api/src/routers/index.ts")).toContain("projects: projectsRouter");
    expect(files.get("packages/db/src/schema/index.ts")).toContain("./projects");
    expect(files.get("packages/auth/src/permissions.ts")).toMatch(
      /member: .*project: \["create", "update"\]/u,
    );
    expect(files.get("apps/web/src/app/dashboard/dashboard.tsx")).toContain("<ProjectOverview />");
    for (const manifest of ["package.json", "packages/db/package.json"]) {
      expect(readJson<PackageJson>(files, manifest).scripts?.["db:seed"], manifest).toBeDefined();
    }
  });

  it("changes nothing in projects without it", async () => {
    const files = await generate({ addons: ["auth-organization"] });

    expect([...files.keys()].filter((file) => /projects?[./]|seed/u.test(file))).toEqual([]);
    expect(files.get("packages/auth/src/permissions.ts")).not.toContain("project:");
    expect(readJson<PackageJson>(files, "package.json").scripts?.["db:seed"]).toBeUndefined();
  });

  it("adds its tests and their packages only with vitest", async () => {
    const [without, withVitest] = await Promise.all([
      generate(),
      generate({ addons: [...baseConfig.addons, "vitest"] }),
    ]);
    const pglite = (files: Map<string, string>) =>
      readJson<PackageJson>(files, "packages/api/package.json").devDependencies?.[
        "@electric-sql/pglite"
      ];

    expect(without.has(ROUTER_TEST)).toBe(false);
    expect(pglite(without)).toBeUndefined();
    expect(withVitest.has(ROUTER_TEST)).toBe(true);
    expect(pglite(withVitest)).toBeDefined();
  });

  it("isolates the table with row-level security when the project has it", async () => {
    const [plain, rls] = await Promise.all([generate(), generate({ rls: true })]);
    const schema = (files: Map<string, string>) => files.get("packages/db/src/schema/projects.ts");

    expect(schema(plain)).toContain("project_organization_id_idx");
    expect(schema(rls)).toContain("tenantTable(");
  });

  it("translates its text and puts every message in the source catalog", async () => {
    const [plain, translated] = await Promise.all([
      generate(),
      generate({
        i18n: "i18next",
        i18nOptions: { sourceLocale: "en", locales: ["en", "fr"], translateSkill: false },
      }),
    ]);

    expect(plain.get(PROJECT_LIST)).not.toMatch(/\bt\(|useTranslation/u);
    const catalog = readJson<Record<string, string>>(translated, CATALOG);
    const used = [...(translated.get(PROJECT_LIST) ?? "").matchAll(/\bt\("([^"]+)"/gu)];
    expect(used.length).toBeGreaterThan(5);
    for (const [, message] of used) expect(catalog[message!], message).toBe(message);
  });

  it("stays out of other web apps", async () => {
    const projectDir = await createProject("example-feature-apps", {
      addons: ["turborepo", ...baseConfig.addons],
      apps: [
        { kind: "frontend", frontend: "next" },
        { kind: "frontend", name: "admin", frontend: "next" },
        { kind: "backend", backend: "hono", runtime: "bun" },
      ],
    });

    expect(await fs.pathExists(join(projectDir, PROJECT_LIST))).toBe(true);
    const dashboard = "src/app/dashboard/dashboard.tsx";
    const source = await fs.readFile(join(projectDir, "apps/admin", dashboard), "utf8");
    expect(source).not.toContain("ProjectOverview");
    expect(await fs.pathExists(join(projectDir, "apps/admin/src/app/projects"))).toBe(false);
  });

  const unsupported: [name: string, overrides: Partial<CreateOptions>, reason: string][] = [
    ["tRPC", { api: "trpc" }, "oRPC"],
    ["SQLite", { database: "sqlite" }, "Drizzle with Postgres"],
    ["no organizations", { addons: ["example-feature"] }, "auth-organization"],
    ["another frontend", { frontend: ["tanstack-router"] }, "example-feature"],
    ["a desktop build", { addons: [...baseConfig.addons, "tauri"] }, "Tauri"],
  ];
  for (const [name, overrides, reason] of unsupported) {
    it(`rejects ${name}`, async () => {
      const result = await createVirtual({ ...baseConfig, ...overrides } as CreateOptions);
      expect(result.isErr()).toBe(true);
      if (result.isErr()) expect(result.error.message).toContain(reason);
    });
  }

  it("cannot be added to an existing project", async () => {
    const projectDir = await createProject("example-feature-add", {
      frontend: ["next"],
      backend: "hono",
      runtime: "bun",
      addons: ["auth-organization"],
    });
    const added = await add({ projectDir, addons: ["example-feature"], install: false });
    expect(added.success).toBe(false);
    expect(added.error).toContain("during project creation");
  });
});
