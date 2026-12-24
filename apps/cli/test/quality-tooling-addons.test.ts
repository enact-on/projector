import { describe, expect, it } from "bun:test";
import { join } from "node:path";

import { validateBundleAnalyzerCompatibility } from "@better-t-stack/types";
import fs from "fs-extra";

import { generateAppHandler as generateApp } from "../src/helpers/core/generate-handler";
import { add, create, createVirtual } from "../src/index";
import { collectFiles, SMOKE_DIR } from "./setup";

type CreateOptions = Parameters<typeof createVirtual>[0];

const baseConfig = {
  projectName: "quality-test",
  packageManager: "bun",
  install: false,
  git: false,
  payments: "none",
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

  it("pins Lefthook and installs the hooks on every install", async () => {
    const files = await generate({ addons: ["turborepo", "lefthook"] });
    const root = JSON.parse(file(files, "package.json"));
    expect(root.devDependencies.lefthook).toMatch(/^\^?\d/);
    // A project created without git must still install.
    expect(root.scripts.prepare).toBe("lefthook install || exit 0");
  });

  it.each(["bun", "pnpm", "npm"] as const)(
    "pins every tool the generated %s scripts download",
    async (packageManager) => {
      const files = await generate({
        packageManager,
        runtime: "node",
        database: "postgres",
        webDeploy: "vercel",
        serverDeploy: "vercel",
        addons: ["turborepo", "lefthook"],
      });
      const unpinned: string[] = [];
      for (const [path, content] of files) {
        if (!path.endsWith("package.json")) continue;
        const scripts = (JSON.parse(content) as { scripts?: Record<string, string> }).scripts;
        for (const [name, script] of Object.entries(scripts ?? {})) {
          // `pnpm dlx tool`, `npx --yes tool` and `bunx tool` download whatever is newest.
          const runs = script.matchAll(/(?:dlx|bunx|bun x|npx --yes) (@?[\w./-]+(?:@[^\s]+)?)/g);
          for (const [, tool] of runs) {
            if (tool && !/.@\d/.test(tool)) unpinned.push(`${path} ${name}: ${tool}`);
          }
        }
      }
      expect(unpinned).toEqual([]);
    },
  );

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
    // No separate client app: the constant would be unused, which oxlint and Biome reject.
    expect(fullstack).not.toContain("CLIENT_APPS");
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

  it("allows publicProcedure only in routers/public.ts and names the project's guards", async () => {
    const files = await generate({
      addons: ["turborepo", "boundaries", "auth-organization", "auth-admin"],
    });
    const architecture = file(files, "eslint.architecture.config.js");
    expect(architecture).toContain('files: ["packages/api/src/**/*.{ts,tsx,mts,cts}"]');
    expect(architecture).toContain(
      'ignores: ["packages/api/src/index.ts", "packages/api/src/routers/public.ts"]',
    );
    expect(architecture).toContain("ImportSpecifier[imported.name='publicProcedure']");
    expect(architecture).toContain(
      "ImportDeclaration[source.value='@orpc/server'] > ImportSpecifier[imported.name='os']",
    );
    expect(architecture).toContain(
      "Use protectedProcedure, orgProcedure, orgPermissionProcedure, adminProcedure or permissionProcedure",
    );

    const publicRouter = file(files, "packages/api/src/routers/public.ts");
    expect(publicRouter).toContain("healthCheck: publicProcedure.handler(");
    const router = file(files, "packages/api/src/routers/index.ts");
    expect(router).toContain("...publicProcedures,");
    expect(router).not.toContain("publicProcedure ");
    expect(router).not.toContain("publicProcedure.");
  });

  it("names the tRPC builders and skips the guard rule without auth", async () => {
    const trpc = file(
      await generate({ api: "trpc", auth: "clerk", addons: ["turborepo", "boundaries"] }),
      "eslint.architecture.config.js",
    );
    expect(trpc).toContain(
      "ImportDeclaration[source.value='@trpc/server'] > ImportSpecifier[imported.name='initTRPC']",
    );
    expect(trpc).toContain("ImportSpecifier[imported.name='t']");
    expect(trpc).toContain("Use protectedProcedure from packages/api/src/index.ts.");

    const noAuth = await generate({ auth: "none", addons: ["turborepo", "boundaries"] });
    expect(file(noAuth, "eslint.architecture.config.js")).not.toContain("PUBLIC_PROCEDURE_MESSAGE");
    expect(file(noAuth, "packages/api/src/routers/public.ts")).toContain("healthCheck");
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
  ignoreIssues?: Record<string, string[]>;
  ignoreUnresolved?: string[];
  rules: Record<string, string>;
  workspaces?: Record<string, KnipWorkspace>;
};

async function knipConfig(overrides: Partial<CreateOptions>) {
  const files = await generate({ addons: ["turborepo", "knip"], ...overrides });
  return JSON.parse(file(files, "knip.json")) as KnipConfig;
}

describe("knip addon", () => {
  it("lists the Alchemy stack as an entry when the project has an infra package", async () => {
    // Email through SES alone adds packages/infra, with every app deployed elsewhere.
    const files = await generate({ addons: ["turborepo", "knip"], emailDeploy: "ses" });
    expect(files.has("packages/infra/alchemy.run.ts")).toBe(true);
    const { workspaces } = JSON.parse(file(files, "knip.json")) as KnipConfig;
    expect(workspaces?.["packages/infra"]).toEqual({ entry: ["alchemy.run.ts"] });

    const without = await generate({ addons: ["turborepo", "knip"] });
    const config = JSON.parse(file(without, "knip.json")) as KnipConfig;
    expect(config.workspaces?.["packages/infra"]).toBeUndefined();
  });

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
    // SWC's compiled output imports @swc/helpers; no source file does.
    expect(config.workspaces?.["apps/web"]?.ignoreDependencies).toEqual(["@swc/helpers"]);

    const reactRouter = await knipConfig({ frontend: ["react-router"] });
    expect(reactRouter.ignoreUnresolved).toEqual([String.raw`(^|/)\+types/`]);
  });

  it("treats the i18n translation scripts as entries", async () => {
    const lingui = await knipConfig({ frontend: ["tanstack-router"], i18n: "lingui" });
    expect(lingui.workspaces?.["packages/i18n"]?.entry).toEqual(["scripts/*.ts"]);
    // Paraglide discovers its config file in the inlang project; nothing imports it.
    const paraglide = await knipConfig({ frontend: ["tanstack-router"], i18n: "paraglide" });
    expect(paraglide.workspaces?.["packages/i18n"]?.entry).toEqual([
      "scripts/*.ts",
      "project.inlang/paraglide.config.mjs",
    ]);
    const none = await knipConfig({ frontend: ["tanstack-router"], i18n: "none" });
    expect(none.workspaces?.["packages/i18n"]).toBeUndefined();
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

  it("gives each app after the first its own workspace, like the first of its kind", async () => {
    const config = await knipConfig({
      frontend: ["next"],
      extraApps: [
        { kind: "frontend", name: "admin", frontend: "next" },
        { kind: "frontend", name: "site", frontend: "tanstack-router" },
        { kind: "backend", name: "worker", backend: "hono" },
      ],
      addons: ["turborepo", "knip", "env-check"],
    });
    const web = config.workspaces?.["apps/web"];
    expect(web?.ignoreDependencies).toEqual(["@swc/helpers"]);
    expect(config.workspaces?.["apps/admin"]).toEqual(web);
    expect(config.workspaces?.["apps/site"]?.entry).toEqual([
      "src/env.ts",
      "src/env.schema.ts",
      "src/routes/**/*.{ts,tsx}",
    ]);
    expect(config.workspaces?.["apps/worker"]).toEqual(config.workspaces?.["apps/server"]);
  });

  it("adds a workspace for an app that generate app adds later", async () => {
    const projectDir = await createOnDisk("knip-generate-app", ["turborepo", "knip"]);
    const generated = await generateApp(
      { projectDir, kind: "frontend", name: "admin", frontend: "tanstack-router", install: false },
      { silent: true },
    );
    expect(generated?.success).toBe(true);
    const config = (await fs.readJson(join(projectDir, "knip.json"))) as KnipConfig;
    expect(config.workspaces?.["apps/admin"]).toEqual(config.workspaces?.["apps/web"]);
  });

  it("lists i18next's CLI config and the unrouted server demo as entries", async () => {
    const files = await generate({
      frontend: ["next"],
      addons: ["turborepo", "knip"],
      i18n: "i18next",
      i18nOptions: { sourceLocale: "en", locales: ["en", "fr"], translateSkill: false },
    });
    const config = JSON.parse(file(files, "knip.json")) as KnipConfig;
    expect(config.workspaces?.["packages/i18n"]?.entry).toContain("i18next.config.ts");
    // The app's i18n module re-exports only what the app imports from it; knip fails the rest.
    expect(file(files, "apps/web/src/i18n.ts")).not.toContain("currentLocale");
    expect(config.workspaces?.["apps/server"]?.entry).toContain("src/i18n-demo.ts");
    // Lingui serves its demo from a server route, so nothing needs listing.
    const lingui = await knipConfig({ frontend: ["next"], i18n: "lingui" });
    expect(lingui.workspaces?.["apps/server"]).toBeUndefined();
  });

  it("lists OneSignal's service worker as an entry, because the browser loads it by URL", async () => {
    const config = await knipConfig({ addons: ["turborepo", "knip", "onesignal"] });
    expect(config.workspaces?.["apps/web"]?.entry).toContain("public/OneSignalSDKWorker.js");

    const svelte = await knipConfig({
      frontend: ["svelte"],
      addons: ["turborepo", "knip", "onesignal"],
    });
    expect(svelte.workspaces?.["apps/web"]?.entry).toContain("static/OneSignalSDKWorker.js");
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

/** Projector's own copy of the anti-slop rules, which the addon ships unchanged. */
const VENDORED_ANTI_SLOP = join(import.meta.dir, "../../../tools/oxlint/anti-slop");

type OxlintConfig = {
  plugins: string[];
  jsPlugins: { name: string; specifier: string }[];
  rules: Record<string, string>;
};

describe("anti-slop addon", () => {
  it("ships the rules with their licence, a config with nine errors, and lint:slop", async () => {
    const files = await generate({ addons: ["turborepo", "anti-slop"] });
    expect(file(files, "tools/oxlint/anti-slop/LICENSE")).toContain(
      "Copyright (c) 2026 Dillon Mulroy",
    );
    const config = JSON.parse(file(files, ".oxlintrc.anti-slop.json")) as OxlintConfig;
    // Only the anti-slop rules: Oxlint's default plugins and correctness rules stay off.
    expect(config.plugins).toEqual([]);
    expect(config.jsPlugins).toEqual([
      { name: "anti-slop", specifier: "./tools/oxlint/anti-slop/index.ts" },
    ]);
    const errors = Object.keys(config.rules).filter((rule) => config.rules[rule] === "error");
    expect(errors).toHaveLength(9);
    // It conflicts with ESLint's max-params cap, which calls for an options object.
    expect(config.rules["anti-slop/no-object-parameters"]).toBe("off");
    for (const rule of Object.keys(config.rules)) {
      const name = rule.replace("anti-slop/", "");
      expect(files.has(`tools/oxlint/anti-slop/rules/${name}.ts`), rule).toBe(true);
    }

    const pkg = JSON.parse(file(files, "package.json")) as Scripts;
    expect(pkg.scripts["lint:slop"]).toBe("oxlint -c .oxlintrc.anti-slop.json");
    expect(pkg.scripts.lint).toBe("bun run lint:slop");
    expect(Object.keys(pkg.devDependencies ?? {})).toEqual(
      expect.arrayContaining(["oxlint", "@oxlint/plugins"]),
    );
    expect(file(files, "README.md")).toContain("`bun run lint:slop`");
  });

  it("ships Projector's vendored rules unchanged", async () => {
    const files = await generate({ addons: ["turborepo", "anti-slop"] });
    const vendored = await Array.fromAsync(new Bun.Glob("**/*").scan(VENDORED_ANTI_SLOP));
    expect(vendored.length).toBeGreaterThan(10);
    for (const path of vendored) {
      expect(file(files, `tools/oxlint/anti-slop/${path}`), path).toBe(
        await fs.readFile(join(VENDORED_ANTI_SLOP, path), "utf8"),
      );
    }
  });

  it("runs after an existing lint script and leaves the other linters' configs alone", async () => {
    const vitePlus = await generate({ addons: ["vite-plus", "anti-slop"] });
    const pkg = JSON.parse(file(vitePlus, "package.json")) as Scripts;
    expect(pkg.scripts.lint).toBe("vp lint && bun run lint:slop");

    const oxlint = await generate({ addons: ["turborepo", "oxlint", "anti-slop"] });
    expect(file(oxlint, ".oxlintrc.json")).not.toContain("anti-slop");
    expect(oxlint.has(".oxlintrc.anti-slop.json")).toBe(true);

    const eslint = await generate({
      packageManager: "pnpm",
      addons: ["turborepo", "eslint", "anti-slop"],
    });
    expect(file(eslint, "eslint.config.js")).not.toContain("anti-slop");
    expect((JSON.parse(file(eslint, "package.json")) as Scripts).scripts.lint).toBe(
      "pnpm run lint:slop",
    );
  });

  it("keeps knip from failing on the vendored helpers' exports, on create and on add", async () => {
    const config = await knipConfig({ addons: ["turborepo", "knip", "anti-slop"] });
    expect(config.ignoreIssues).toEqual({ "tools/oxlint/anti-slop/**": ["exports"] });
    expect((await knipConfig({})).ignoreIssues).toBeUndefined();

    const projectDir = await createOnDisk("anti-slop-add-knip", ["turborepo", "knip"]);
    const added = await add({ projectDir, addons: ["anti-slop"], install: false });
    expect(added.success).toBe(true);
    const patched = (await fs.readJson(join(projectDir, "knip.json"))) as KnipConfig;
    expect(patched.ignoreIssues).toEqual({ "tools/oxlint/anti-slop/**": ["exports"] });
    expect(await fs.pathExists(join(projectDir, ".oxlintrc.anti-slop.json"))).toBe(true);
    expect(await fs.pathExists(join(projectDir, "tools/oxlint/anti-slop/index.ts"))).toBe(true);
    const pkg = await fs.readJson(join(projectDir, "package.json"));
    expect(pkg.scripts["lint:slop"]).toBe("oxlint -c .oxlintrc.anti-slop.json");
    expect(pkg.scripts.lint).toBe("bun run lint:slop");
    expect(pkg.devDependencies["@oxlint/plugins"]).toBeDefined();
  });
});

type SizeLimitCheck = { name: string; path: string[]; limit: string };
type Scripts = { scripts: Record<string, string>; devDependencies?: Record<string, string> };

async function bundleFiles(overrides: Partial<CreateOptions>) {
  return generate({ addons: ["turborepo", "bundle-analyzer"], ...overrides });
}

function sizeLimit(files: Map<string, string>) {
  return JSON.parse(file(files, "apps/web/.size-limit.json")) as SizeLimitCheck[];
}

describe("bundle-analyzer addon", () => {
  it("adds a Vite analysis config, a size budget and root scripts", async () => {
    const files = await bundleFiles({ frontend: ["tanstack-router"] });
    const analyzeConfig = file(files, "apps/web/vite.analyze.config.ts");
    expect(analyzeConfig).toContain('from "rollup-plugin-visualizer"');
    expect(analyzeConfig).toContain('import viteConfig from "./vite.config"');
    expect(analyzeConfig).toContain('environment.name === "client"');
    expect(file(files, "apps/web/stats/.gitignore")).toBe("*\n!.gitignore\n");

    const web = JSON.parse(file(files, "apps/web/package.json")) as Scripts;
    expect(web.scripts.analyze).toEndWith("vite build --config vite.analyze.config.ts");
    expect(web.scripts.size).toBe("bun run build && size-limit");
    expect(Object.keys(web.devDependencies ?? {})).toEqual(
      expect.arrayContaining(["size-limit", "@size-limit/file", "rollup-plugin-visualizer"]),
    );

    const root = JSON.parse(file(files, "package.json")) as Scripts;
    expect(root.scripts.size).toBe("bun run --filter web size");
    expect(root.scripts.analyze).toBe("bun run --filter web analyze");
    expect(file(files, "README.md")).toContain("bun run analyze");

    const [check] = sizeLimit(files);
    expect(check?.path).toEqual(["dist/assets/*.js"]);
    expect(check?.limit).toBe("275 kB");
  });

  it("raises the budget for client SDKs measured on the scaffold", async () => {
    const files = await bundleFiles({
      frontend: ["tanstack-router"],
      addons: ["turborepo", "bundle-analyzer", "sentry", "posthog"],
    });
    expect(sizeLimit(files)[0]?.limit).toBe("500 kB");
  });

  it("raises the budget for the chat UIs and Better Auth screens", async () => {
    const assistant = await bundleFiles({
      frontend: ["tanstack-router"],
      addons: ["turborepo", "bundle-analyzer", "mastra", "assistant-ui"],
    });
    // 275 kB scaffold + 275 kB for assistant-ui; Mastra runs on the server.
    expect(sizeLimit(assistant)[0]?.limit).toBe("550 kB");

    const auth = await bundleFiles({
      frontend: ["tanstack-router"],
      addons: ["turborepo", "bundle-analyzer", "auth-two-factor", "auth-passkey"],
    });
    expect(sizeLimit(auth)[0]?.limit).toBe("300 kB");
  });

  it.each([
    ["i18next", "475 kB"],
    ["paraglide", "425 kB"],
  ] as const)("adds the %s runtime to the Next.js budget", async (i18n, limit) => {
    const files = await bundleFiles({ frontend: ["next"], i18n });
    expect(sizeLimit(files)[0]?.limit).toBe(limit);
  });

  it("uses the framework's own analyzer for Next.js and Nuxt, without serving it", async () => {
    const next = await bundleFiles({ frontend: ["next"] });
    expect((JSON.parse(file(next, "apps/web/package.json")) as Scripts).scripts.analyze).toEndWith(
      "next analyze --output",
    );
    expect(next.has("apps/web/vite.analyze.config.ts")).toBe(false);
    expect(sizeLimit(next)[0]?.path).toEqual([".next/static/**/*.js"]);

    const nuxt = await bundleFiles({ frontend: ["nuxt"] });
    expect((JSON.parse(file(nuxt, "apps/web/package.json")) as Scripts).scripts.analyze).toEndWith(
      "nuxt analyze --no-serve",
    );
  });

  it("keeps the budget but skips the Turbopack-only analyzer when Paraglide builds Next.js", async () => {
    const files = await bundleFiles({ frontend: ["next"], i18n: "paraglide" });
    const web = JSON.parse(file(files, "apps/web/package.json")) as Scripts;
    expect(web.scripts.analyze).toBeUndefined();
    expect(web.scripts.size).toBeDefined();
    expect((JSON.parse(file(files, "package.json")) as Scripts).scripts.analyze).toBeUndefined();
    const readme = file(files, "README.md");
    expect(readme).toContain("## Bundle Size");
    expect(readme).not.toContain("run analyze");
  });

  it("merges into Astro's vite.plugins and imports from vite-plus when Vite+ is used", async () => {
    const astro = await bundleFiles({ frontend: ["astro"] });
    expect(file(astro, "apps/web/astro.analyze.config.mjs")).toContain(
      'import appConfig from "./astro.config.mjs"',
    );

    const vitePlus = await generate({
      frontend: ["tanstack-router"],
      addons: ["vite-plus", "bundle-analyzer"],
    });
    expect(file(vitePlus, "apps/web/vite.analyze.config.ts")).toContain('from "vite-plus"');
  });

  it("rejects Astro sites that Alchemy builds during deploy", () => {
    const result = validateBundleAnalyzerCompatibility({
      frontend: ["astro"],
      webDeploy: "cloudflare",
    });
    expect(result.isCompatible).toBe(false);
    expect(validateBundleAnalyzerCompatibility({ frontend: ["astro"] }).isCompatible).toBe(true);
  });

  it("lists React Router's analysis config as a knip entry, on create and on add", async () => {
    const files = await generate({
      frontend: ["react-router"],
      addons: ["turborepo", "knip", "bundle-analyzer"],
    });
    const knip = JSON.parse(file(files, "knip.json")) as KnipConfig;
    expect(knip.workspaces?.["apps/web"]?.entry).toContain("vite.analyze.config.ts");

    const projectDir = join(SMOKE_DIR, "bundle-analyzer-add");
    const created = await create(projectDir, {
      ...baseConfig,
      projectName: undefined,
      frontend: ["react-router"],
      addons: ["turborepo", "knip"],
      directoryConflict: "overwrite",
      disableAnalytics: true,
    } as CreateOptions);
    if (created.isErr()) throw created.error;
    const added = await add({ projectDir, addons: ["bundle-analyzer"], install: false });
    expect(added.success).toBe(true);
    const patched = (await fs.readJson(join(projectDir, "knip.json"))) as KnipConfig;
    expect(patched.workspaces?.["apps/web"]?.entry).toContain("vite.analyze.config.ts");
    expect(await fs.pathExists(join(projectDir, "apps/web/.size-limit.json"))).toBe(true);
  });
});

describe("stylelint addon", () => {
  it("adds the config, lint:css in root lint, and the design token check", async () => {
    const files = await generate({ addons: ["turborepo", "stylelint"] });
    const config = file(files, "stylelint.config.mjs");
    expect(config).toContain('extends: ["stylelint-config-standard"]');
    expect(config).toContain("packages/ui/src/styles/globals.css");
    expect(config).toContain('"value-type-custom-property-required-list"');

    const pkg = JSON.parse(file(files, "package.json")) as Scripts;
    expect(pkg.scripts["lint:css"]).toBe(
      'stylelint "**/*.css" --allow-empty-input && node scripts/check-design-tokens.mjs',
    );
    expect(pkg.scripts.lint).toBe("bun run lint:css");
    expect(Object.keys(pkg.devDependencies ?? {})).toEqual(
      expect.arrayContaining([
        "stylelint",
        "stylelint-config-standard",
        "stylelint-order",
        "@google/design.md",
      ]),
    );
    expect(files.has("scripts/check-design-tokens.mjs")).toBe(true);
    expect(file(files, "README.md")).toContain("`bun run lint:css`");
  });

  it("lints stylesheets without a token check when there is no shared UI package", async () => {
    const files = await generate({ frontend: ["svelte"], addons: ["turborepo", "stylelint"] });
    const pkg = JSON.parse(file(files, "package.json")) as Scripts;
    expect(pkg.scripts["lint:css"]).toBe('stylelint "**/*.css" --allow-empty-input');
    expect(files.has("scripts/check-design-tokens.mjs")).toBe(false);
    expect(files.has("DESIGN.md")).toBe(false);
  });

  it("runs after an existing lint script", async () => {
    const files = await generate({ addons: ["vite-plus", "stylelint"] });
    const pkg = JSON.parse(file(files, "package.json")) as Scripts;
    expect(pkg.scripts.lint).toBe("vp lint && bun run lint:css");
  });

  it("lints staged stylesheets from Lefthook", async () => {
    const files = await generate({
      packageManager: "pnpm",
      addons: ["turborepo", "lefthook", "oxlint", "stylelint"],
    });
    const lefthook = file(files, "lefthook.yml");
    expect(lefthook).toContain("- name: oxlint");
    expect(lefthook).toContain("- name: stylelint");
    expect(lefthook).toContain("pnpm exec stylelint --allow-empty-input {staged_files}");
    expect(lefthook).not.toContain("Add your pre-commit commands here");
  });

  it("lints staged stylesheets from Husky", async () => {
    const projectDir = await createOnDisk("stylelint-husky", ["turborepo", "husky", "stylelint"]);
    const pkg = await fs.readJson(join(projectDir, "package.json"));
    expect(pkg["lint-staged"]["*.css"]).toBe("stylelint --allow-empty-input");
  });

  it("wires lint:css and DESIGN.md's token check on add", async () => {
    const projectDir = await createOnDisk("stylelint-add", ["turborepo"]);
    expect(await fs.pathExists(join(projectDir, "DESIGN.md"))).toBe(true);
    expect(await fs.pathExists(join(projectDir, "scripts/check-design-tokens.mjs"))).toBe(false);

    const added = await add({ projectDir, addons: ["stylelint"], install: false });
    expect(added.success).toBe(true);
    expect(await fs.pathExists(join(projectDir, "stylelint.config.mjs"))).toBe(true);
    expect(await fs.pathExists(join(projectDir, "scripts/check-design-tokens.mjs"))).toBe(true);
    const pkg = await fs.readJson(join(projectDir, "package.json"));
    expect(pkg.scripts["lint:css"]).toBe(
      'stylelint "**/*.css" --allow-empty-input && node scripts/check-design-tokens.mjs',
    );
    expect(pkg.scripts["design:check"]).toBe("node scripts/check-design-tokens.mjs");
    expect(pkg.scripts.lint).toBe("bun run lint:css");
    expect(pkg.devDependencies["@google/design.md"]).toBeDefined();
  });
});
