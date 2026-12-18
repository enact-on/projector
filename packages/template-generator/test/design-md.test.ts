import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { ProjectConfig } from "@better-t-stack/types";
import { lint } from "@google/design.md/linter";

import { loadTemplates } from "../src/core/template-reader";
import { generate } from "../src/generator";
import {
  DESIGN_CHECK_COMMAND,
  DESIGN_CHECK_SCRIPT_PATH,
  parseGlobalsCss,
} from "../src/processors/design-md-generator";
import { createHttpShadcnRegistryClient } from "../src/shadcn";
import type { TemplateData } from "../src/template-handlers";
import type { GeneratorOptions, VirtualDirectory } from "../src/types";

const fixturesDir = fileURLToPath(new URL("./fixtures/shadcn/", import.meta.url));
// Inside the package so the emitted script resolves @google/design.md.
const scratchDir = fileURLToPath(new URL("./.tmp-design-md/", import.meta.url));

const GLOBALS = "packages/ui/src/styles/globals.css";

const BASE_CONFIG: ProjectConfig = {
  projectName: "acme",
  projectDir: "/tmp/acme",
  relativePath: "acme",
  database: "none",
  orm: "none",
  backend: "none",
  runtime: "none",
  frontend: ["tanstack-router"],
  addons: [],
  auth: "none",
  payments: "none",
  git: false,
  packageManager: "bun",
  install: false,
  dbSetup: "none",
  api: "none",
  webDeploy: "none",
  serverDeploy: "none",
};

let templates: TemplateData;
let server: ReturnType<typeof Bun.serve>;
let origin = "";

beforeAll(async () => {
  templates = await loadTemplates();
  server = Bun.serve({
    port: 0,
    fetch: async (request) => {
      const url = new URL(request.url);
      let fixture: string | undefined;
      if (url.pathname === "/init") {
        const base = url.searchParams.get("base") ?? "base";
        const style = url.searchParams.get("style") ?? "maia";
        fixture = `init/${base}-${style}.json`;
      } else {
        const match = /^\/r\/styles\/([^/]+)\/([^/]+)\.json$/.exec(url.pathname);
        if (match) fixture = `styles/${match[1]}/${match[2]}.json`;
      }
      if (fixture === undefined) return new Response("not found", { status: 404 });
      try {
        return new Response(await readFile(`${fixturesDir}${fixture}`, "utf8"), {
          headers: { "content-type": "application/json" },
        });
      } catch {
        return new Response("not found", { status: 404 });
      }
    },
  });
  origin = `http://localhost:${server.port}`;
});

afterAll(() => {
  server.stop(true);
  rmSync(scratchDir, { recursive: true, force: true });
});

async function generateFiles(
  overrides: Partial<ProjectConfig>,
  options: Partial<GeneratorOptions> = {},
): Promise<Map<string, string>> {
  const result = await generate({
    config: { ...BASE_CONFIG, ...overrides },
    templates,
    ...options,
  });
  if (!result.isOk()) throw new Error(`generate failed: ${result.error.message}`);
  const files = new Map<string, string>();
  const walk = (dir: VirtualDirectory): void => {
    for (const child of dir.children) {
      if (child.type === "file") files.set(child.path, child.content);
      else walk(child);
    }
  };
  walk(result.value.root);
  return files;
}

function read(files: Map<string, string>, path: string): string {
  const content = files.get(path);
  if (content === undefined) throw new Error(`missing generated file ${path}`);
  return content;
}

function expectMirrorsGlobals(files: Map<string, string>): void {
  const report = lint(read(files, "DESIGN.md"));
  const tokens = parseGlobalsCss(read(files, GLOBALS));

  expect(report.findings.filter((finding) => finding.severity === "error")).toEqual([]);
  // Unreferenced standalone colors (border, ring, charts, ...) are expected;
  // anything else on a fresh project is noise or a regression.
  const warningRules = new Set(
    report.findings
      .filter((finding) => finding.severity === "warning")
      .map((finding) => finding.rule),
  );
  expect([...warningRules]).toEqual(["orphaned-tokens"]);

  expect(tokens.light.size).toBeGreaterThan(0);
  for (const name of tokens.light.keys()) {
    expect(report.designSystem.colors.has(name)).toBe(true);
  }
  for (const name of tokens.dark.keys()) {
    expect(report.designSystem.colors.has(`dark.${name}`)).toBe(true);
  }
}

describe("DESIGN.md generation", () => {
  test("is generated for React web projects from the default theme", async () => {
    const files = await generateFiles({});

    expectMirrorsGlobals(files);
    const design = read(files, "DESIGN.md");
    expect(design).toContain("## Do's and Don'ts");
    expect(design).toContain("`button`");
    expect(design).toContain("`@acme/ui/components/<name>`");
    expect(design).toContain("- `bg-background` with `text-muted-foreground`");
    // No lint addon: no drift check is wired.
    expect(files.has(DESIGN_CHECK_SCRIPT_PATH)).toBe(false);
    expect(design).not.toContain(DESIGN_CHECK_COMMAND);
  });

  test("mirrors a shadcn preset theme", async () => {
    const files = await generateFiles(
      { frontend: ["next"], shadcn: { preset: "maia", base: "baseui" } },
      { registry: createHttpShadcnRegistryClient({ baseUrl: origin }) },
    );

    expectMirrorsGlobals(files);
  });

  test("is not generated without the shared UI package", async () => {
    const files = await generateFiles({ frontend: ["svelte"] });

    expect(files.has("DESIGN.md")).toBe(false);
    expect(files.has(DESIGN_CHECK_SCRIPT_PATH)).toBe(false);
  });

  test("wires the drift check with the oxlint addon", async () => {
    const files = await generateFiles({ addons: ["oxlint"] });
    const pkg = JSON.parse(read(files, "package.json")) as {
      scripts: Record<string, string>;
      devDependencies: Record<string, string>;
    };

    expect(files.has(DESIGN_CHECK_SCRIPT_PATH)).toBe(true);
    expect(pkg.scripts["design:check"]).toBe(DESIGN_CHECK_COMMAND);
    expect(pkg.devDependencies["@google/design.md"]).toBeDefined();
    expect(read(files, "DESIGN.md")).toContain(DESIGN_CHECK_COMMAND);
    expect(JSON.parse(read(files, ".oxlintrc.json")).settings.shadcn.note).toContain("DESIGN.md");
  });

  test("runs the drift check from the stylelint addon's lint:css", async () => {
    const files = await generateFiles({ addons: ["stylelint"] });
    const pkg = JSON.parse(read(files, "package.json")) as {
      scripts: Record<string, string>;
      devDependencies: Record<string, string>;
    };

    expect(files.has(DESIGN_CHECK_SCRIPT_PATH)).toBe(true);
    expect(pkg.scripts["design:check"]).toBe(DESIGN_CHECK_COMMAND);
    expect(pkg.devDependencies["@google/design.md"]).toBeDefined();
    expect(pkg.scripts["lint:css"]?.startsWith("stylelint ")).toBe(true);
    expect(pkg.scripts["lint:css"]?.endsWith(`&& ${DESIGN_CHECK_COMMAND}`)).toBe(true);
    expect(read(files, "DESIGN.md")).toContain(DESIGN_CHECK_COMMAND);
  });

  test("chains the drift check into the Vite+ check script", async () => {
    const files = await generateFiles({ addons: ["vite-plus"] });
    const pkg = JSON.parse(read(files, "package.json")) as { scripts: Record<string, string> };

    expect(pkg.scripts["check"]?.endsWith(`&& ${DESIGN_CHECK_COMMAND}`)).toBe(true);
    expect(read(files, "vite.config.ts")).toContain("DESIGN.md");
  });
});

describe("generated design:check script", () => {
  function runCheck(files: Map<string, string>, mutateCss?: (css: string) => string) {
    const dir = join(scratchDir, crypto.randomUUID());
    for (const path of ["DESIGN.md", GLOBALS, DESIGN_CHECK_SCRIPT_PATH]) {
      const target = join(dir, path);
      mkdirSync(dirname(target), { recursive: true });
      const content = read(files, path);
      writeFileSync(target, path === GLOBALS && mutateCss ? mutateCss(content) : content);
    }
    const result = Bun.spawnSync(["node", DESIGN_CHECK_SCRIPT_PATH], { cwd: dir });
    return {
      exitCode: result.exitCode,
      output: `${result.stdout.toString()}${result.stderr.toString()}`,
      dir,
    };
  }

  test("passes on freshly generated files and fails on drift", async () => {
    const files = await generateFiles({ addons: ["oxlint"] });

    const clean = runCheck(files);
    expect(clean.output).toContain("matches globals.css");
    expect(clean.exitCode).toBe(0);

    const drifted = runCheck(files, (css) =>
      css.replace(/(:root\s*\{[^}]*--primary:\s*)[^;]+;/, "$1oklch(0.6 0.2 30);"),
    );
    expect(drifted.exitCode).toBe(1);
    expect(drifted.output).toContain("colors.primary");
    expect(readFileSync(join(drifted.dir, GLOBALS), "utf8")).toContain("oklch(0.6 0.2 30)");

    // A color declared straight in the theme block, as @shadcn/lint suggests.
    const added = runCheck(files, (css) =>
      css.replace("@theme inline {", "@theme inline {\n  --color-brand: oklch(0.6 0.2 30);"),
    );
    expect(added.exitCode).toBe(1);
    expect(added.output).toContain("colors.brand is in globals.css but missing from DESIGN.md");
    // Spawns node three times; each loads the markdown toolchain.
  }, 30_000);

  test("fails when a color lacks a dark value or a Tailwind utility", async () => {
    const files = await generateFiles({ addons: ["stylelint"] });

    const lightOnly = runCheck(files, (css) =>
      css.replace(/(\.dark\s*\{[^}]*?)\n\s*--warning:[^;]+;/, "$1"),
    );
    expect(lightOnly.exitCode).toBe(1);
    expect(lightOnly.output).toContain("--warning is in :root but has no dark value in .dark.");

    const hidden = runCheck(files, (css) =>
      css.replace(/\n\s*--color-success: var\(--success\);/, ""),
    );
    expect(hidden.exitCode).toBe(1);
    expect(hidden.output).toContain("--success is not exposed to Tailwind");
    expect(hidden.output).toContain("--color-success: var(--success);");
  }, 30_000);

  test("passes on a shadcn preset theme", async () => {
    const files = await generateFiles(
      { frontend: ["next"], addons: ["stylelint"], shadcn: { preset: "maia", base: "baseui" } },
      { registry: createHttpShadcnRegistryClient({ baseUrl: origin }) },
    );

    const clean = runCheck(files);
    expect(clean.output).toContain("matches globals.css");
    expect(clean.exitCode).toBe(0);
  }, 30_000);
});
