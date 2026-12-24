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
import { formatProject } from "../src/utils/file-formatter";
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

/**
 * `create` with `apps` must give the project that creating the first apps and
 * then running `generate app` for each extra app gives, once both are formatted
 * the way `create` formats its output.
 */
async function expectCreateAppsMatchesGenerateApp(
  projectName: string,
  base: Partial<ProjectConfig>,
  first: Parameters<typeof runCreateTest>[0]["apps"],
  extras: ExtraApp[],
) {
  const stepwise = await runCreateTest({
    projectName: `steps/${projectName}`,
    addons: ["turborepo"],
    ...base,
    apps: first,
  });
  expectSuccess(stepwise);
  for (const app of extras) {
    const result = await generateApp({ projectDir: stepwise.projectDir, install: false, ...app });
    expect(result.error).toBeUndefined();
  }
  const formatted = await formatProject(stepwise.projectDir);
  expect(formatted.isOk()).toBe(true);

  const together = await runCreateTest({
    projectName: `together/${projectName}`,
    addons: ["turborepo"],
    ...base,
    apps: [...(first ?? []), ...extras],
  });
  expectSuccess(together);

  const expected = await snapshot(stepwise.projectDir);
  const actual = await snapshot(together.projectDir);
  for (const files of [expected, actual]) {
    files.delete("bts.jsonc");
    // Each project gets its own random auth secret.
    for (const [path, content] of files) {
      files.set(path, content.replace(/^BETTER_AUTH_SECRET=.*$/m, "BETTER_AUTH_SECRET=<random>"));
    }
    // `create` lists every app in the README; `generate app` leaves a README the user owns as is.
    const readme = files.get("README.md") ?? "";
    files.set("README.md", readme.replace(/(## Project Structure\s+```\n).*?```/su, "$1```"));
  }
  expect([...actual.keys()].sort()).toEqual([...expected.keys()].sort());
  for (const [path, content] of expected) {
    expect({ path, content: actual.get(path) }).toEqual({ path, content });
  }
}

describe("create with apps matches create + generate app", () => {
  it("A: Hono project with a second backend and a second web app", async () => {
    await expectCreateAppsMatchesGenerateApp(
      "oracle-a",
      { api: "trpc" },
      [
        { kind: "frontend", frontend: "tanstack-router" },
        { kind: "backend", backend: "hono", runtime: "bun" },
      ],
      [
        { kind: "backend", name: "worker", backend: "fastify" },
        { kind: "frontend", name: "admin", frontend: "next" },
      ],
    );
  }, 180_000);

  it("B: fullstack Next project with a separate Hono backend", async () => {
    await expectCreateAppsMatchesGenerateApp(
      "oracle-b",
      { api: "orpc" },
      [
        { kind: "frontend", frontend: "next" },
        { kind: "backend", backend: "self" },
      ],
      [{ kind: "backend", name: "api", backend: "hono", runtime: "bun" }],
    );
  }, 180_000);

  it("Better Auth project with a second web app", async () => {
    await expectCreateAppsMatchesGenerateApp(
      "oracle-auth",
      { api: "orpc", auth: "better-auth" },
      [
        { kind: "frontend", frontend: "react-router" },
        { kind: "backend", backend: "hono", runtime: "bun" },
      ],
      [{ kind: "frontend", name: "admin", frontend: "next" }],
    );
  }, 180_000);

  it("C: Node Express project with a Bun Elysia backend", async () => {
    await expectCreateAppsMatchesGenerateApp(
      "oracle-c",
      { api: "orpc" },
      [
        { kind: "frontend", frontend: "react-router" },
        { kind: "backend", backend: "express", runtime: "node" },
      ],
      [{ kind: "backend", name: "edge", backend: "elysia", runtime: "bun" }],
    );
  }, 180_000);
});
