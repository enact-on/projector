import { describe, expect, it } from "bun:test";
import { join } from "node:path";

import fs from "fs-extra";

import { add, create, createVirtual } from "../src/index";
import { collectFiles, SMOKE_DIR } from "./setup";

type CreateOptions = Parameters<typeof createVirtual>[0];

const baseConfig = {
  projectName: "quality-test",
  packageManager: "bun",
  install: false,
  git: false,
  payments: "none",
  examples: ["none"],
  auth: "better-auth",
  api: "orpc",
  database: "sqlite",
  orm: "drizzle",
  dbSetup: "none",
  webDeploy: "none",
  serverDeploy: "none",
  frontend: ["tanstack-router"],
  backend: "hono",
  runtime: "bun",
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

function devDependencies(files: Map<string, string>, path = "package.json") {
  return (
    (JSON.parse(file(files, path)) as { devDependencies?: Record<string, string> })
      .devDependencies ?? {}
  );
}

async function createOnDisk(name: string, addons: CreateOptions["addons"]) {
  const projectDir = join(SMOKE_DIR, name);
  const result = await create(projectDir, {
    ...baseConfig,
    projectName: undefined,
    addons,
    directoryConflict: "overwrite",
    disableAnalytics: true,
  } as CreateOptions);
  if (result.isErr()) throw result.error;
  return projectDir;
}

describe("commitlint addon", () => {
  it("adds the config, dependencies and a Husky commit-msg hook", async () => {
    const files = await generate({ addons: ["turborepo", "husky", "commitlint"] });
    expect(file(files, "commitlint.config.js")).toContain("@commitlint/config-conventional");
    expect(Object.keys(devDependencies(files))).toEqual(
      expect.arrayContaining([
        "@commitlint/cli",
        "@commitlint/config-conventional",
        "@commitlint/types",
      ]),
    );
    expect(file(files, ".husky/commit-msg").trim()).toBe('bun x commitlint --edit "$1"');
    expect(file(files, "README.md")).toContain("Conventional Commits");
  });

  it("uses the package manager's local binary runner", async () => {
    const pnpm = await generate({
      packageManager: "pnpm",
      addons: ["turborepo", "husky", "commitlint"],
    });
    expect(file(pnpm, ".husky/commit-msg")).toContain('pnpm exec commitlint --edit "$1"');
    const npm = await generate({
      packageManager: "npm",
      addons: ["turborepo", "husky", "commitlint"],
    });
    expect(file(npm, ".husky/commit-msg")).toContain('npx --no -- commitlint --edit "$1"');
  });

  it("adds a commit-msg job to Lefthook", async () => {
    const files = await generate({ addons: ["turborepo", "lefthook", "commitlint"] });
    const lefthook = file(files, "lefthook.yml");
    expect(lefthook).toContain("commit-msg:");
    expect(lefthook).toContain("run: bun x commitlint --edit {1}");
    expect(files.has(".husky/commit-msg")).toBe(false);
  });

  it("requires Husky or Lefthook", async () => {
    const result = await createVirtual({
      ...baseConfig,
      addons: ["turborepo", "commitlint"],
    } as CreateOptions);
    expect(result.isErr()).toBe(true);
    if (result.isErr()) expect(result.error.message).toContain("husky");
  });

  it("is added to an existing Husky project with its hook", async () => {
    const projectDir = await createOnDisk("commitlint-add-husky", ["turborepo", "husky"]);
    const added = await add({ projectDir, addons: ["commitlint"], install: false });
    expect(added.success).toBe(true);
    expect(await fs.readFile(join(projectDir, ".husky/commit-msg"), "utf8")).toContain(
      "commitlint --edit",
    );
    expect(await fs.pathExists(join(projectDir, "commitlint.config.js"))).toBe(true);
    const pkg = await fs.readJson(join(projectDir, "package.json"));
    expect(pkg.devDependencies["@commitlint/cli"]).toBeDefined();
  });

  it("is added to an existing Lefthook project without dropping its jobs", async () => {
    const projectDir = await createOnDisk("commitlint-add-lefthook", ["turborepo", "lefthook"]);
    const added = await add({ projectDir, addons: ["commitlint"], install: false });
    expect(added.success).toBe(true);
    const lefthook = await fs.readFile(join(projectDir, "lefthook.yml"), "utf8");
    expect(lefthook).toContain("pre-commit:");
    expect(lefthook).toContain("commitlint --edit {1}");
  });

  it("refuses to be added to a project without git hooks", async () => {
    const projectDir = await createOnDisk("commitlint-add-nohooks", ["turborepo"]);
    const added = await add({ projectDir, addons: ["commitlint"], install: false });
    expect(added.success).toBe(false);
    expect(await fs.pathExists(join(projectDir, "commitlint.config.js"))).toBe(false);
  });
});

describe("boundaries addon", () => {
  it("writes the architecture config with the project scope and plugin placeholders", async () => {
    const files = await generate({ addons: ["turborepo", "boundaries"] });
    const architecture = file(files, "eslint.architecture.config.js");
    expect(architecture).toContain('const SCOPE = "@quality-test";');
    // Handlebars must not consume the plugin's own placeholders.
    expect(architecture).toContain('"!{{ from.element.captured.app }}"');
    expect(architecture).toContain("{{ dependency.source }}");
    const pkg = JSON.parse(file(files, "package.json")) as {
      scripts: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    expect(pkg.scripts["lint:architecture"]).toBe(
      "eslint --config eslint.architecture.config.js .",
    );
    expect(Object.keys(pkg.devDependencies)).toEqual(
      expect.arrayContaining([
        "eslint",
        "@typescript-eslint/parser",
        "eslint-plugin-boundaries",
        "eslint-import-resolver-typescript",
      ]),
    );
  });

  it("treats the web app as client code only when the backend is separate", async () => {
    const separate = file(
      await generate({ addons: ["turborepo", "boundaries"] }),
      "eslint.architecture.config.js",
    );
    expect(separate).toContain('const CLIENT_APPS = "web";');
    expect(separate).not.toContain('type: "app-components", captured: { app: "web" }');

    const fullstack = file(
      await generate({
        frontend: ["next"],
        backend: "self",
        runtime: "none",
        addons: ["turborepo", "boundaries"],
      }),
      "eslint.architecture.config.js",
    );
    expect(fullstack).toContain('const CLIENT_APPS = "__none__";');
    expect(fullstack).toContain('type: "app-components", captured: { app: "web" }');

    const withNative = file(
      await generate({
        frontend: ["tanstack-router", "native-bare"],
        addons: ["turborepo", "boundaries"],
      }),
      "eslint.architecture.config.js",
    );
    expect(withNative).toContain('const CLIENT_APPS = "{web,native}";');
  });

  it("is added to an existing project with the right client apps", async () => {
    const projectDir = await createOnDisk("boundaries-add", ["turborepo"]);
    const added = await add({ projectDir, addons: ["boundaries"], install: false });
    expect(added.success).toBe(true);
    const architecture = await fs.readFile(
      join(projectDir, "eslint.architecture.config.js"),
      "utf8",
    );
    expect(architecture).toContain('const CLIENT_APPS = "web";');
    const pkg = await fs.readJson(join(projectDir, "package.json"));
    expect(pkg.scripts["lint:architecture"]).toBeDefined();
    expect(pkg.devDependencies["eslint-plugin-boundaries"]).toBeDefined();
  });
});

describe("dependency-cruiser addon", () => {
  it("adds the shared config, the per-workspace runner and lint:deps", async () => {
    const files = await generate({ addons: ["turborepo", "dependency-cruiser"] });
    const config = file(files, ".dependency-cruiser.cjs");
    for (const rule of [
      "no-circular",
      "not-to-unresolvable",
      "no-non-package-json",
      "not-to-dev-dep",
      "no-duplicate-dep-types",
    ]) {
      expect(config).toContain(`name: "${rule}"`);
    }
    expect(file(files, "scripts/check-deps.mjs")).toContain("DEPCRUISE_BUNDLED");
    const pkg = JSON.parse(file(files, "package.json")) as {
      scripts: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    expect(pkg.scripts["lint:deps"]).toBe("node scripts/check-deps.mjs");
    expect(pkg.devDependencies["dependency-cruiser"]).toBeDefined();
  });

  it("is added to an existing project", async () => {
    const projectDir = await createOnDisk("depcruise-add", ["turborepo"]);
    const added = await add({ projectDir, addons: ["dependency-cruiser"], install: false });
    expect(added.success).toBe(true);
    expect(await fs.pathExists(join(projectDir, ".dependency-cruiser.cjs"))).toBe(true);
    expect(await fs.pathExists(join(projectDir, "scripts/check-deps.mjs"))).toBe(true);
    const pkg = await fs.readJson(join(projectDir, "package.json"));
    expect(pkg.scripts["lint:deps"]).toBe("node scripts/check-deps.mjs");
  });
});

type KnipWorkspace = {
  entry?: string[];
  ignoreDependencies?: string[];
  ignoreIssues?: Record<string, string[]>;
  prisma?: boolean;
};
type KnipConfig = {
  ignoreUnresolved?: string[];
  rules: Record<string, string>;
  workspaces?: Record<string, KnipWorkspace>;
};

async function knipConfig(overrides: Partial<CreateOptions>) {
  const files = await generate({ addons: ["turborepo", "knip"], ...overrides });
  return JSON.parse(file(files, "knip.json")) as KnipConfig;
}

describe("knip addon", () => {
  it("adds knip.json and lint:unused", async () => {
    const files = await generate({ addons: ["turborepo", "knip"] });
    const pkg = JSON.parse(file(files, "package.json")) as { scripts: Record<string, string> };
    expect(pkg.scripts["lint:unused"]).toBe("knip");
    expect(devDependencies(files).knip).toBeDefined();
    const config = JSON.parse(file(files, "knip.json")) as KnipConfig;
    expect(config.rules.dependencies).toBe("warn");
    expect(config.rules.files).toBeUndefined();
  });

  it("treats TanStack route files as entries until the route tree is generated", async () => {
    const config = await knipConfig({ frontend: ["tanstack-router"] });
    expect(config.workspaces?.["apps/web"]?.entry).toEqual([
      "src/env.ts",
      "src/routes/**/*.{ts,tsx}",
    ]);
    expect(config.ignoreUnresolved).toEqual([String.raw`(^|/)routeTree\.gen$`]);
  });

  it("only ignores what knip's own plugins miss", async () => {
    const config = await knipConfig({ frontend: ["next"] });
    expect(config.ignoreUnresolved).toBeUndefined();
    expect(config.workspaces?.["apps/web"]?.entry).toEqual(["src/env.ts"]);

    const reactRouter = await knipConfig({ frontend: ["react-router"] });
    expect(reactRouter.ignoreUnresolved).toEqual([String.raw`(^|/)\+types/`]);
  });

  it("covers SvelteKit's empty #lib barrel, Expo updates and prisma.config.ts", async () => {
    const svelte = await knipConfig({ frontend: ["svelte"] });
    expect(svelte.workspaces?.["apps/web"]?.entry).toContain("src/lib/index.ts");
    expect(svelte.workspaces?.["apps/web"]?.ignoreIssues).toEqual({ "package.json": ["subpaths"] });

    const native = await knipConfig({ frontend: ["tanstack-router", "native-bare"] });
    expect(native.workspaces?.["apps/native"]?.ignoreDependencies).toEqual(["expo-updates"]);

    const prisma = await knipConfig({ orm: "prisma" });
    expect(prisma.workspaces?.["packages/db"]).toEqual({
      entry: ["prisma.config.ts"],
      prisma: false,
    });
  });

  it("lists env-check specs as entries, because check-env.ts imports them dynamically", async () => {
    const config = await knipConfig({ addons: ["turborepo", "knip", "env-check"] });
    expect(config.workspaces?.["apps/web"]?.entry).toContain("src/env.schema.ts");
    expect(config.workspaces?.["apps/server"]?.entry).toEqual(["src/env.schema.ts"]);

    const varlock = await knipConfig({ addons: ["turborepo", "knip", "env-check", "varlock"] });
    expect(varlock.workspaces?.["apps/server"]).toBeUndefined();
  });

  it("is added to an existing project", async () => {
    const projectDir = await createOnDisk("knip-add", ["turborepo"]);
    const added = await add({ projectDir, addons: ["knip"], install: false });
    expect(added.success).toBe(true);
    expect(await fs.pathExists(join(projectDir, "knip.json"))).toBe(true);
    const pkg = await fs.readJson(join(projectDir, "package.json"));
    expect(pkg.scripts["lint:unused"]).toBe("knip");
  });
});
