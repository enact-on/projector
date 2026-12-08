import { describe, expect, test } from "bun:test";

import type { ProjectConfig } from "@better-t-stack/types";

import { loadTemplates } from "../src/core/template-reader";
import { VirtualFileSystem } from "../src/core/virtual-fs";
import { runProjectPipeline } from "../src/generator";

/**
 * Durable Object and container bindings attach to a class by name, so the Worker's
 * main module must export it: Hono's `src/index.ts` and Nitro's `exports.cloudflare.ts`.
 */

function workersConfig(overrides: Partial<ProjectConfig> = {}): ProjectConfig {
  return {
    projectName: "classes",
    projectDir: "/tmp/classes",
    relativePath: "classes",
    database: "none",
    orm: "none",
    backend: "hono",
    runtime: "workers",
    frontend: ["tanstack-router"],
    addons: ["turborepo"],
    examples: [],
    auth: "none",
    payments: "none",
    emailRenderer: "none",
    emailDeploy: "none",
    i18n: "none",
    git: false,
    packageManager: "bun",
    install: false,
    dbSetup: "none",
    api: "orpc",
    webDeploy: "cloudflare",
    serverDeploy: "cloudflare",
    ...overrides,
  };
}

const templates = await loadTemplates();
const CLASS_ADDONS = [
  "cloudflare-durable-objects",
  "cloudflare-containers",
  "cloudflare-sandboxes",
] as const;

async function generate(overrides: Partial<ProjectConfig>): Promise<VirtualFileSystem> {
  const vfs = new VirtualFileSystem();
  await runProjectPipeline(vfs, templates, workersConfig(overrides));
  return vfs;
}

describe("Cloudflare class exports", () => {
  test("Hono on Workers exports each selected class from its entry", async () => {
    const vfs = await generate({ addons: ["turborepo", ...CLASS_ADDONS] });
    const entry = vfs.readFile("apps/server/src/index.ts") ?? "";
    expect(entry).toContain('export { Counter } from "./cloudflare/counter";');
    expect(entry).toContain('export { AppContainer } from "./cloudflare/app-container";');
    expect(entry).toContain('export { Sandbox } from "./cloudflare/sandbox";');
    expect(entry).toContain("export default app;");
    expect(vfs.readFile("apps/server/src/cloudflare/counter.ts")).toBeDefined();
  });

  test("Hono exports only the classes of selected addons", async () => {
    const vfs = await generate({ addons: ["turborepo", "cloudflare-durable-objects"] });
    const entry = vfs.readFile("apps/server/src/index.ts") ?? "";
    expect(entry).toContain("export { Counter }");
    expect(entry).not.toContain("AppContainer");
    expect(entry).not.toContain("Sandbox");
  });

  test("Hono without class addons exports no classes", async () => {
    const vfs = await generate({ addons: ["turborepo", "cloudflare-kv"] });
    const entry = vfs.readFile("apps/server/src/index.ts") ?? "";
    expect(entry).not.toMatch(/export \{ (Counter|AppContainer|Sandbox) \}/);
  });

  test("Nitro on Workers exports classes through exports.cloudflare.ts", async () => {
    const vfs = await generate({
      backend: "nitro",
      addons: ["turborepo", "cloudflare-durable-objects", "cloudflare-containers"],
    });
    const entry = vfs.readFile("apps/server/exports.cloudflare.ts") ?? "";
    expect(entry).toContain('export { Counter } from "./src/cloudflare/counter";');
    expect(entry).toContain('export { AppContainer } from "./src/cloudflare/app-container";');
    expect(entry).not.toContain("Sandbox");
    // A server entry would take over unmatched requests; class exports must not add one.
    expect(vfs.readFile("apps/server/server/server.ts")).toBeUndefined();
  });

  test("Nitro without class addons has no Cloudflare exports file", async () => {
    const vfs = await generate({ backend: "nitro", addons: ["turborepo", "cloudflare-kv"] });
    expect(vfs.readFile("apps/server/exports.cloudflare.ts")).toBeUndefined();
  });

  test("a self app on a Cloudflare web deploy gets no class modules", async () => {
    const vfs = await generate({
      backend: "self",
      frontend: ["next"],
      runtime: "none",
      serverDeploy: "none",
      addons: ["turborepo", "cloudflare-durable-objects", "cloudflare-kv"],
    });
    expect(vfs.readFile("apps/web/src/cloudflare/counter.ts")).toBeUndefined();
    expect(vfs.readFile("apps/web/src/cloudflare/kv.ts")).toBeDefined();
  });
});
