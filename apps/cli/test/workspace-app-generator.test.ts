import { describe, expect, it } from "bun:test";

import type { ProjectConfig } from "@better-t-stack/types";
import { ScaffoldAppInputSchema } from "@better-t-stack/types";

import { generateAlchemyRun } from "../../../packages/template-generator/src/generators/alchemy/render";
import {
  buildWorkspaceAppConfig,
  planWorkspaceApp,
  type PlanWorkspaceAppInput,
} from "../../../packages/template-generator/src/generators/workspace-app";
import { ALCHEMY_RUN_FILE } from "../../../packages/template-generator/src/generators/workspace-app-alchemy";
import { EMBEDDED_TEMPLATES } from "../../../packages/template-generator/src/templates.generated";

const baseConfig: ProjectConfig = {
  projectName: "acme",
  projectDir: "/virtual/p",
  relativePath: ".",
  database: "postgres",
  orm: "drizzle",
  backend: "hono",
  runtime: "bun",
  frontend: ["tanstack-router"],
  addons: ["turborepo"],
  auth: "none",
  payments: "none",
  i18n: "none",
  emailRenderer: "none",
  emailDeploy: "none",
  git: false,
  packageManager: "bun",
  install: false,
  dbSetup: "none",
  api: "trpc",
  webDeploy: "none",
  serverDeploy: "none",
};

const SERVER_ENV_COMMAND = "varlock codegen --path ./apps/server/";

/** Existing monorepo files the planner must see, but never return. */
function existingProjectFiles(): Map<string, string> {
  return new Map([
    ["packages/config/package.json", JSON.stringify({ name: "@acme/config" })],
    ["packages/api/package.json", JSON.stringify({ name: "@acme/api" })],
    ["packages/ui/package.json", JSON.stringify({ name: "@acme/ui" })],
    [
      "package.json",
      JSON.stringify({
        name: "acme",
        scripts: {
          "env:generate": SERVER_ENV_COMMAND,
          postinstall: SERVER_ENV_COMMAND,
        },
        devDependencies: { varlock: "1.23.0" },
      }),
    ],
  ]);
}

type PackageJson = {
  name: string;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

function readPackage(files: Map<string, string>, path: string): PackageJson {
  const content = files.get(path);
  if (content === undefined) throw new Error(`Missing planned file: ${path}`);
  return JSON.parse(content) as PackageJson;
}

function readRootPackage(result: { rootFiles: Map<string, string> }): PackageJson {
  return readPackage(result.rootFiles, "package.json");
}

function countOccurrences(value: string, needle: string): number {
  return value.split(needle).length - 1;
}

function allKeysStartWith(files: Map<string, string>, prefix: string): boolean {
  return [...files.keys()].every((key) => key.startsWith(prefix));
}

/**
 * Planner warnings other than app wiring notes. These fixtures have no
 * apps/server sources, so every frontend plan also asks to allow its origin by
 * hand, and adds shared packages the fixture omits.
 */
function planWarnings(warnings: string[]): string[] {
  return warnings.filter(
    (warning) =>
      !warning.startsWith("Allow http://localhost:") && !warning.startsWith("Added shared package"),
  );
}

function hasKeyStartingWith(files: Map<string, string>, prefix: string): boolean {
  return [...files.keys()].some((key) => key.startsWith(prefix));
}

const sharedInput = {
  config: baseConfig,
  templates: EMBEDDED_TEMPLATES,
} satisfies Omit<PlanWorkspaceAppInput, "kind" | "name" | "existingFiles" | "frontend" | "backend">;

describe("backend app runtime", () => {
  const backendConfig = (config: ProjectConfig, runtime?: "bun" | "node") =>
    buildWorkspaceAppConfig({
      ...sharedInput,
      config,
      kind: "backend",
      name: "api",
      backend: "hono",
      runtime,
      existingFiles: new Map(),
    });

  it("inherits the project's runtime by default", () => {
    expect(backendConfig({ ...baseConfig, runtime: "node" }).runtime).toBe("node");
  });

  it("uses the app's own runtime when given", () => {
    expect(backendConfig({ ...baseConfig, runtime: "node" }, "bun").runtime).toBe("bun");
  });

  it("falls back to bun in a fullstack project without a server runtime", () => {
    const fullstack = { ...baseConfig, backend: "self" as const, runtime: "none" as const };
    const config = backendConfig(fullstack);
    expect(config.backend).toBe("hono");
    expect(config.runtime).toBe("bun");
  });

  it("rejects a runtime on frontend and mobile apps", () => {
    const parsed = ScaffoldAppInputSchema.safeParse({
      kind: "frontend",
      name: "admin",
      frontend: "next",
      runtime: "bun",
    });
    expect(parsed.success).toBe(false);
  });
});

describe("planWorkspaceApp", () => {
  it("renders the project's shadcn base in a generated React app", async () => {
    const toggleFor = async (base: "radixui" | "react-aria" | undefined) => {
      const result = await planWorkspaceApp({
        ...sharedInput,
        config: { ...baseConfig, shadcn: base ? { preset: "vega", base } : undefined },
        kind: "frontend",
        name: "admin",
        frontend: "tanstack-router",
        existingFiles: existingProjectFiles(),
      });
      return result.files.get("apps/admin/src/components/mode-toggle.tsx") ?? "";
    };

    expect(await toggleFor("radixui")).toContain("asChild");
    expect(await toggleFor("react-aria")).not.toContain("render={");
    expect(await toggleFor(undefined)).toContain("render={");
  });

  it("points a later app at its own sign-in when sessions are separate", async () => {
    const existingFiles = existingProjectFiles();
    existingFiles.set(
      "apps/server/.env",
      "CORS_ORIGIN=http://localhost:3001\nAPP_ORIGINS=admin=http://localhost:3002\n",
    );
    const result = await planWorkspaceApp({
      ...sharedInput,
      config: { ...baseConfig, auth: "better-auth", separateSessions: true },
      kind: "frontend",
      name: "staff",
      frontend: "tanstack-router",
      existingFiles,
    });

    expect(result.files.get("apps/staff/src/lib/auth-client.ts") ?? "").toContain(
      'basePath: "/api/staff-auth",',
    );
    expect(result.projectFileUpdates.get("apps/server/.env") ?? "").toMatch(
      /^APP_ORIGINS=admin=http:\/\/localhost:3002,staff=http:\/\/localhost:\d+$/m,
    );
  });

  describe("frontend kind", () => {
    const plan = () =>
      planWorkspaceApp({
        ...sharedInput,
        kind: "frontend",
        name: "admin",
        frontend: "next",
        existingFiles: existingProjectFiles(),
      });

    it("emits every file under apps/<name> and rewrites the package name", async () => {
      const result = await plan();

      expect(allKeysStartWith(result.files, "apps/admin/")).toBe(true);
      expect(readPackage(result.files, "apps/admin/package.json").name).toBe("admin");
      expect(planWarnings(result.warnings)).toEqual([]);
    });

    it("links preloaded workspace packages as dependencies", async () => {
      const pkg = readPackage((await plan()).files, "apps/admin/package.json");

      expect(pkg.dependencies?.["@acme/api"]).toBe("workspace:*");
      expect(pkg.dependencies?.["@acme/ui"]).toBe("workspace:*");
    });

    it("contains generated app source", async () => {
      expect(hasKeyStartingWith((await plan()).files, "apps/admin/src/")).toBe(true);
    });

    it("never leaks the canonical subtree or other app dirs", async () => {
      const keys = [...(await plan()).files.keys()];

      expect(keys.some((key) => key.startsWith("apps/web/"))).toBe(false);
      expect(keys.some((key) => key.startsWith("apps/server/"))).toBe(false);
      expect(keys.some((key) => key.startsWith("apps/native/"))).toBe(false);
    });
  });

  describe("mobile kind", () => {
    const plan = () =>
      planWorkspaceApp({
        ...sharedInput,
        kind: "mobile",
        name: "mobile",
        frontend: "native-bare",
        existingFiles: existingProjectFiles(),
      });

    it("extracts the native canonical subtree under apps/<name>", async () => {
      const result = await plan();

      expect(allKeysStartWith(result.files, "apps/mobile/")).toBe(true);
      expect(readPackage(result.files, "apps/mobile/package.json").name).toBe("mobile");
      expect(planWarnings(result.warnings)).toEqual([]);
    });

    it("never leaks apps/native or apps/web", async () => {
      const keys = [...(await plan()).files.keys()];

      expect(keys.some((key) => key.startsWith("apps/native/"))).toBe(false);
      expect(keys.some((key) => key.startsWith("apps/web/"))).toBe(false);
    });
  });

  describe("backend kind", () => {
    const plan = () =>
      planWorkspaceApp({
        ...sharedInput,
        kind: "backend",
        name: "worker",
        backend: "hono",
        existingFiles: existingProjectFiles(),
      });

    it("extracts the server canonical subtree under apps/<name>", async () => {
      const result = await plan();

      // Shared packages the worker needs but the fixture lacks (e.g. packages/db) are added too.
      const allowedPrefixes = ["apps/worker/", ...result.addedPackages.map((dir) => `${dir}/`)];
      expect(
        [...result.files.keys()].every((key) => allowedPrefixes.some((p) => key.startsWith(p))),
      ).toBe(true);
      expect(result.addedPackages.every((dir) => dir.startsWith("packages/"))).toBe(true);
      expect(readPackage(result.files, "apps/worker/package.json").name).toBe("worker");
      expect(result.files.has("apps/worker/src/index.ts")).toBe(true);
      expect(planWarnings(result.warnings)).toEqual([]);
    });

    it("links the preloaded api workspace package", async () => {
      const pkg = readPackage((await plan()).files, "apps/worker/package.json");

      expect(pkg.dependencies?.["@acme/api"]).toBe("workspace:*");
    });

    it("never leaks the canonical apps/server dir", async () => {
      expect(hasKeyStartingWith((await plan()).files, "apps/server/")).toBe(false);
    });
  });

  describe("catalog reuse", () => {
    it("rewrites generated shared dependencies to the existing catalog", async () => {
      const existingFiles = new Map([
        [
          "package.json",
          JSON.stringify({
            name: "acme",
            workspaces: { packages: ["apps/*", "packages/*"], catalog: { next: "^16.4.2" } },
          }),
        ],
        ["packages/config/package.json", JSON.stringify({ name: "@acme/config" })],
        ["packages/api/package.json", JSON.stringify({ name: "@acme/api" })],
        ["packages/ui/package.json", JSON.stringify({ name: "@acme/ui" })],
      ]);

      const result = await planWorkspaceApp({
        ...sharedInput,
        kind: "frontend",
        name: "admin",
        frontend: "next",
        existingFiles,
      });

      expect(readPackage(result.files, "apps/admin/package.json").dependencies?.next).toBe(
        "catalog:",
      );
      expect(allKeysStartWith(result.files, "apps/admin/")).toBe(true);
    });

    it("persists only catalog changes and never the handler root mutations", async () => {
      const originalScripts = {
        "env:generate": "varlock codegen --path ./apps/server/",
        postinstall: "echo hi && varlock codegen --path ./apps/server/",
      };
      const existingFiles = new Map([
        [
          "package.json",
          JSON.stringify({
            name: "acme",
            scripts: originalScripts,
            devDependencies: { typescript: "^6.0.3", varlock: "1.23.0" },
            workspaces: { packages: ["apps/*", "packages/*"], catalog: {} },
          }),
        ],
        [
          "packages/config/package.json",
          JSON.stringify({ name: "@acme/config", dependencies: { next: "^16.4.2" } }),
        ],
        [
          "packages/api/package.json",
          JSON.stringify({ name: "@acme/api", dependencies: { next: "^16.4.2" } }),
        ],
      ]);

      const result = await planWorkspaceApp({
        ...sharedInput,
        kind: "frontend",
        name: "admin",
        frontend: "next",
        existingFiles,
      });

      expect(readPackage(result.files, "apps/admin/package.json").dependencies?.next).toBe(
        "catalog:",
      );

      // Incremental generation runs the full handlers, which mutate the root
      // package.json for a fresh scaffold (varlock scripts, workspace deps).
      // Restoring before the catalog run discards those mutations; the only
      // script change that persists is wiring the new app's env codegen path.
      const rootContent = result.rootFiles.get("package.json");
      expect(rootContent).toBeDefined();
      const root = JSON.parse(rootContent!) as {
        scripts?: Record<string, string>;
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
        workspaces?: { catalog?: Record<string, string> };
      };

      expect(root.scripts).toEqual({
        "env:generate":
          "varlock codegen --path ./apps/server/ && varlock codegen --path ./apps/admin/",
        postinstall:
          "echo hi && varlock codegen --path ./apps/server/ && varlock codegen --path ./apps/admin/",
      });
      expect(Object.keys(root.devDependencies ?? {})).toEqual(["typescript", "varlock"]);
      expect(root.devDependencies?.typescript).toBe("catalog:");
      expect(root.devDependencies?.varlock).toBe("catalog:");
      expect(root.dependencies).toBeUndefined();
      expect(root.workspaces?.catalog?.next).toBe("^16.4.2");
    });
  });

  describe("varlock wiring", () => {
    function varlockProjectFiles(): Map<string, string> {
      return new Map([
        [
          "package.json",
          JSON.stringify({
            name: "acme",
            scripts: {
              "env:generate": SERVER_ENV_COMMAND,
              postinstall: `echo hi && ${SERVER_ENV_COMMAND}`,
            },
            devDependencies: { typescript: "^6.0.3" },
            workspaces: {
              packages: ["apps/*", "packages/*"],
              catalog: { varlock: "1.23.0" },
            },
          }),
        ],
        ["packages/config/package.json", JSON.stringify({ name: "@acme/config" })],
        [
          "packages/api/package.json",
          JSON.stringify({ name: "@acme/api", dependencies: { next: "^16.4.2" } }),
        ],
      ]);
    }

    it("declares varlock and the framework integration for a generated frontend app", async () => {
      const result = await planWorkspaceApp({
        ...sharedInput,
        kind: "frontend",
        name: "admin",
        frontend: "next",
        existingFiles: varlockProjectFiles(),
      });

      const pkg = readPackage(result.files, "apps/admin/package.json");

      expect(pkg.dependencies?.varlock ?? pkg.devDependencies?.varlock).toBe("catalog:");
      expect(pkg.dependencies?.["@varlock/nextjs-integration"]).toBeDefined();
    });

    it("declares varlock for a generated backend app", async () => {
      const result = await planWorkspaceApp({
        ...sharedInput,
        kind: "backend",
        name: "worker",
        backend: "hono",
        existingFiles: varlockProjectFiles(),
      });

      const pkg = readPackage(result.files, "apps/worker/package.json");

      expect(pkg.dependencies?.varlock ?? pkg.devDependencies?.varlock).toBe("catalog:");
    });
  });

  describe("root env wiring", () => {
    function wiredProjectFiles(rootScripts: Record<string, string>): Map<string, string> {
      return new Map([
        [
          "package.json",
          JSON.stringify({
            name: "acme",
            scripts: rootScripts,
            devDependencies: { typescript: "^6.0.3", varlock: "1.23.0" },
            workspaces: { packages: ["apps/*", "packages/*"], catalog: {} },
          }),
        ],
        ["packages/config/package.json", JSON.stringify({ name: "@acme/config" })],
        [
          "packages/api/package.json",
          JSON.stringify({ name: "@acme/api", dependencies: { next: "^16.4.2" } }),
        ],
      ]);
    }

    it("appends the new app's varlock codegen path to both root env scripts", async () => {
      const result = await planWorkspaceApp({
        ...sharedInput,
        kind: "frontend",
        name: "admin",
        frontend: "next",
        existingFiles: wiredProjectFiles({
          "env:generate": SERVER_ENV_COMMAND,
          postinstall: `echo hi && ${SERVER_ENV_COMMAND}`,
        }),
      });

      expect(result.files.has("apps/admin/.env.schema")).toBe(true);
      expect(result.envGeneratePath).toBe("apps/admin");
      expect(planWarnings(result.warnings)).toEqual([]);

      const root = readRootPackage(result);
      expect(root.scripts?.["env:generate"]).toBe(
        `${SERVER_ENV_COMMAND} && varlock codegen --path ./apps/admin/`,
      );
      expect(root.scripts?.postinstall).toBe(
        `echo hi && ${SERVER_ENV_COMMAND} && varlock codegen --path ./apps/admin/`,
      );
    });

    it("warns instead of wiring when the root has no env scripts", async () => {
      const existingFiles = new Map([
        [
          "package.json",
          JSON.stringify({
            name: "acme",
            // Uses varlock (catalog) but has no root env scripts to wire into.
            workspaces: { packages: ["apps/*", "packages/*"], catalog: { varlock: "1.23.0" } },
          }),
        ],
        ["packages/config/package.json", JSON.stringify({ name: "@acme/config" })],
        [
          "packages/api/package.json",
          JSON.stringify({ name: "@acme/api", dependencies: { next: "^16.4.2" } }),
        ],
      ]);

      const result = await planWorkspaceApp({
        ...sharedInput,
        kind: "frontend",
        name: "admin",
        frontend: "next",
        existingFiles,
      });

      expect(result.files.has("apps/admin/.env.schema")).toBe(true);
      expect(result.envGeneratePath).toBeUndefined();
      expect(planWarnings(result.warnings)).toHaveLength(1);
      expect(planWarnings(result.warnings)[0]).toContain("varlock codegen --path ./apps/admin/");
      expect(planWarnings(result.warnings)[0]).toContain("bun run env:generate");
    });

    it("does not wire an unrelated postinstall when the root has no varlock dependency", async () => {
      const existingFiles = new Map([
        [
          "package.json",
          JSON.stringify({
            name: "acme",
            scripts: { postinstall: "echo hi" },
            devDependencies: { typescript: "^6.0.3" },
            // Uses varlock (catalog) but has no root varlock dependency to run codegen.
            workspaces: { packages: ["apps/*", "packages/*"], catalog: { varlock: "1.23.0" } },
          }),
        ],
        ["packages/config/package.json", JSON.stringify({ name: "@acme/config" })],
      ]);

      const result = await planWorkspaceApp({
        ...sharedInput,
        kind: "frontend",
        name: "admin",
        frontend: "next",
        existingFiles,
      });

      expect(result.files.has("apps/admin/.env.schema")).toBe(true);
      expect(result.envGeneratePath).toBeUndefined();
      expect(planWarnings(result.warnings)).toHaveLength(1);
      expect(planWarnings(result.warnings)[0]).toContain("varlock codegen --path ./apps/admin/");

      const rootContent = result.rootFiles.get("package.json");
      if (rootContent !== undefined) {
        const root = JSON.parse(rootContent) as { scripts?: Record<string, string> };
        expect(root.scripts?.postinstall).toBe("echo hi");
        expect(root.scripts?.["env:generate"] ?? "").not.toContain("varlock");
      }
    });

    it("does not append the command twice when the root is already wired", async () => {
      const adminCommand = "varlock codegen --path ./apps/admin/";
      const result = await planWorkspaceApp({
        ...sharedInput,
        kind: "frontend",
        name: "admin",
        frontend: "next",
        existingFiles: wiredProjectFiles({
          "env:generate": `${SERVER_ENV_COMMAND} && ${adminCommand}`,
          postinstall: `echo hi && ${SERVER_ENV_COMMAND} && ${adminCommand}`,
        }),
      });

      expect(result.envGeneratePath).toBe("apps/admin");
      expect(planWarnings(result.warnings)).toEqual([]);

      const root = readRootPackage(result);
      const envGenerate = root.scripts?.["env:generate"] ?? "";
      const postinstall = root.scripts?.postinstall ?? "";
      expect(envGenerate).toBe(`${SERVER_ENV_COMMAND} && ${adminCommand}`);
      expect(postinstall).toBe(`echo hi && ${SERVER_ENV_COMMAND} && ${adminCommand}`);
      expect(countOccurrences(envGenerate, adminCommand)).toBe(1);
      expect(countOccurrences(postinstall, adminCommand)).toBe(1);
    });
  });

  it("never returns preloaded existing files", async () => {
    const result = await planWorkspaceApp({
      ...sharedInput,
      kind: "frontend",
      name: "admin",
      frontend: "next",
      existingFiles: existingProjectFiles(),
    });

    expect(result.files.has("packages/api/package.json")).toBe(false);
    expect(result.files.has("package.json")).toBe(false);
  });

  it("lists the new app's env variables in turbo.json globalEnv", async () => {
    const existingFiles = existingProjectFiles();
    existingFiles.set(
      "turbo.json",
      `${JSON.stringify({ tasks: {}, globalEnv: ["NODE_ENV", "VITE_SERVER_URL"] }, null, "\t")}\n`,
    );
    const result = await planWorkspaceApp({
      ...sharedInput,
      kind: "frontend",
      name: "admin",
      frontend: "next",
      existingFiles,
    });

    const turbo = result.projectFileUpdates.get("turbo.json");
    if (turbo === undefined) throw new Error("turbo.json was not updated");
    const globalEnv = (JSON.parse(turbo) as { globalEnv: string[] }).globalEnv;
    const appKeys = [
      ...(result.files.get("apps/admin/.env") ?? "").matchAll(/^([A-Z][A-Z0-9_]*)=/gm),
    ].map((match) => match[1]);
    expect(appKeys.length).toBeGreaterThan(0);
    for (const key of appKeys) expect(globalEnv).toContain(key);
    expect(globalEnv).toContain("VITE_SERVER_URL");
    expect(new Set(globalEnv).size).toBe(globalEnv.length);
    expect(turbo.startsWith('{\n\t"')).toBe(true);
  });

  it("leaves a turbo.json without globalEnv alone", async () => {
    const existingFiles = existingProjectFiles();
    existingFiles.set("turbo.json", JSON.stringify({ tasks: {} }));
    const result = await planWorkspaceApp({
      ...sharedInput,
      kind: "frontend",
      name: "admin",
      frontend: "next",
      existingFiles,
    });
    expect(result.projectFileUpdates.has("turbo.json")).toBe(false);
  });

  it("plans a better-auth frontend app when the server app is absent", async () => {
    const existingFiles = new Map([
      ["packages/config/package.json", JSON.stringify({ name: "@acme/config" })],
      ["packages/db/package.json", JSON.stringify({ name: "@acme/db" })],
      ["packages/ui/package.json", JSON.stringify({ name: "@acme/ui" })],
      ["package.json", JSON.stringify({ name: "acme" })],
    ]);
    // The server app is deliberately not preloaded: the better-auth script
    // block must skip packages that are not part of this workspace plan.
    expect([...existingFiles.keys()].some((key) => key.startsWith("apps/"))).toBe(false);

    const config: ProjectConfig = {
      ...baseConfig,
      auth: "better-auth",
      backend: "hono",
      orm: "drizzle",
      runtime: "bun",
      serverDeploy: "none",
      webDeploy: "none",
    };

    const result = await planWorkspaceApp({
      config,
      kind: "frontend",
      name: "admin-auth",
      frontend: "next",
      existingFiles,
      templates: EMBEDDED_TEMPLATES,
    });

    expect(readPackage(result.files, "apps/admin-auth/package.json").name).toBe("admin-auth");
  });
});

describe("planWorkspaceApp in an Alchemy Cloudflare project", () => {
  const cloudflareConfig: ProjectConfig = {
    ...baseConfig,
    database: "sqlite",
    backend: "hono",
    runtime: "workers",
    api: "orpc",
    auth: "better-auth",
    dbSetup: "d1",
    webDeploy: "cloudflare",
    serverDeploy: "cloudflare",
  };

  function cloudflareProjectFiles(alchemyRun: string): Map<string, string> {
    const files = existingProjectFiles();
    files.set("packages/infra/package.json", JSON.stringify({ name: "@acme/infra" }));
    files.set(ALCHEMY_RUN_FILE, alchemyRun);
    return files;
  }

  const planAstro = (alchemyRun: string, name = "site") =>
    planWorkspaceApp({
      config: cloudflareConfig,
      templates: EMBEDDED_TEMPLATES,
      kind: "frontend",
      name,
      frontend: "astro",
      existingFiles: cloudflareProjectFiles(alchemyRun),
    });

  it("adds an Astro app to the stack, which builds and runs it", async () => {
    const result = await planAstro(generateAlchemyRun(cloudflareConfig));
    const stack = result.projectFileUpdates.get(ALCHEMY_RUN_FILE);

    expect(stack).toBeDefined();
    expect(stack).toContain('const siteWeb = yield* Cloudflare.Website.Astro("site", {');
    expect(stack).toContain('rootDir: "../../apps/site",');
    expect(stack).toContain('Cloudflare.KV.Namespace("site-session")');
    expect(stack).toContain("PUBLIC_SERVER_URL: serverWorker.url.as<string>(),");
    expect(stack).toContain(`port: ${result.port},`);
    expect(stack).toContain("site: siteWeb.url,");
    // Inserted before the stack's result, which still closes the file.
    expect(stack?.indexOf("siteWeb = yield*")).toBeLessThan(stack?.lastIndexOf("return {") ?? 0);
    expect(stack?.trimEnd().endsWith("}),\n);")).toBe(true);

    // Alchemy dev serves it: a `dev` script would start a second server.
    const scripts = readPackage(result.files, "apps/site/package.json").scripts ?? {};
    expect(scripts.dev).toBeUndefined();
    expect(scripts["dev:bare"]).toContain(`--port ${result.port}`);
    expect(result.warnings.some((warning) => warning.includes("outside Alchemy dev"))).toBe(false);
    expect(result.warnings.some((warning) => warning.startsWith("Added apps/site to"))).toBe(true);
  });

  it("leaves a stack file it does not recognise alone and says to add the app", async () => {
    const handWritten = "export default {};\n";
    const result = await planAstro(handWritten);

    expect(result.projectFileUpdates.has(ALCHEMY_RUN_FILE)).toBe(false);
    const scripts = readPackage(result.files, "apps/site/package.json").scripts ?? {};
    expect(scripts.dev).toContain(`--port ${result.port}`);
    expect(scripts["dev:bare"]).toBeUndefined();
    expect(
      result.warnings.some(
        (warning) =>
          warning.includes("outside Alchemy dev") && warning.includes("no build script of its own"),
      ),
    ).toBe(true);
  });

  it("does not add a second resource under a name the stack already uses", async () => {
    const stack = generateAlchemyRun(cloudflareConfig);
    const result = await planAstro(stack, "server");

    expect(result.projectFileUpdates.has(ALCHEMY_RUN_FILE)).toBe(false);
  });
});
