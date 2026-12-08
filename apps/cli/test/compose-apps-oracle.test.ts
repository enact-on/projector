import { describe, expect, it } from "bun:test";
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";

import {
  composeWorkspaceApp,
  EMBEDDED_TEMPLATES,
  VirtualFileSystem,
} from "@better-t-stack/template-generator";
import type { Backend, Frontend, ProjectConfig, Runtime } from "@better-t-stack/types";

import { generateApp } from "../src/index";
import { expectSuccess, runCreateTest } from "./test-utils";

type ExtraApp =
  | { kind: "frontend"; name: string; frontend: Frontend }
  | { kind: "backend"; name: string; backend: Backend; runtime?: Runtime };

const IGNORED = new Set(["node_modules", ".git"]);
const BINARY = "[Binary file]";
// Binary template files in the generated stacks (favicons, app icons, images).
const BINARY_EXTENSIONS = /\.(ico|png|jpe?g|gif|webp|woff2?|ttf)$/;

async function snapshot(root: string): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  const walk = async (dir: string) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (IGNORED.has(entry.name)) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else {
        const path = relative(root, full).replaceAll("\\", "/");
        files.set(path, BINARY_EXTENSIONS.test(path) ? BINARY : await readFile(full, "utf-8"));
      }
    }
  };
  await walk(root);
  return files;
}

/**
 * Adding apps in memory (what `create` with several apps will do) must give
 * the same project as creating it and then running `generate app` per app.
 */
async function expectComposeMatchesGenerateApp(
  projectName: string,
  base: Partial<ProjectConfig>,
  apps: ExtraApp[],
) {
  const seeded = await runCreateTest({ projectName, addons: ["turborepo"], ...base });
  expectSuccess(seeded);
  const before = await snapshot(seeded.projectDir);

  for (const app of apps) {
    const result = await generateApp({ projectDir: seeded.projectDir, install: false, ...app });
    expect(result.error).toBeUndefined();
  }
  const onDisk = await snapshot(seeded.projectDir);

  const vfs = new VirtualFileSystem();
  for (const [path, content] of before) vfs.writeFile(path, content);
  for (const app of apps) {
    await composeWorkspaceApp(vfs, {
      config: seeded.result.projectConfig,
      templates: EMBEDDED_TEMPLATES,
      ...app,
    });
  }
  // The writer copies a binary file only from its template source; one with
  // neither a source nor a copy already on disk never reaches the project.
  const inMemory = new Map<string, string>();
  for (const file of vfs.getAllFiles()) {
    const path = file.replace(/^\//, "");
    const content = vfs.readFile(path) ?? "";
    if (content === BINARY && !vfs.getSourcePath(path) && !before.has(path)) continue;
    inMemory.set(path, content);
  }

  onDisk.delete("bts.jsonc");
  inMemory.delete("bts.jsonc");
  expect([...inMemory.keys()].sort()).toEqual([...onDisk.keys()].sort());
  for (const [path, content] of onDisk) {
    expect({ path, content: inMemory.get(path) }).toEqual({ path, content });
  }
}

describe("composeWorkspaceApp matches generate app", () => {
  it("adds a second backend and a second web app to a Hono project", async () => {
    await expectComposeMatchesGenerateApp(
      "oracle-hono",
      { frontend: ["tanstack-router"], backend: "hono", runtime: "bun", api: "trpc" },
      [
        { kind: "backend", name: "worker", backend: "fastify" },
        { kind: "frontend", name: "admin", frontend: "next" },
      ],
    );
  }, 120_000);

  it("adds a Bun backend to a Node Express project", async () => {
    await expectComposeMatchesGenerateApp(
      "oracle-express",
      { frontend: ["react-router"], backend: "express", runtime: "node", api: "orpc" },
      [{ kind: "backend", name: "edge", backend: "elysia", runtime: "bun" }],
    );
  }, 120_000);
});
