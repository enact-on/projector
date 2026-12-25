import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { join } from "node:path";

import { execa } from "execa";
import fs from "fs-extra";

import { create, update } from "../src/index";
import { SMOKE_DIR } from "./setup";

const IDENTITY = {
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com",
};
const HOME_PAGE = "apps/web/src/routes/index.tsx";
const SERVER = "apps/server/src/index.ts";
const REMOVED = "packages/ui/src/components/checkbox.tsx";

let generated: string;
let root: string;
let projectDir: string;

const git = async (...args: string[]) =>
  (await execa("git", args, { cwd: projectDir, env: IDENTITY })).stdout;
const read = (file: string) => fs.readFile(join(projectDir, file), "utf8");
const edit = async (file: string, change: (content: string) => string) =>
  fs.writeFile(join(projectDir, file), change(await read(file)));
const commit = async (message: string) => {
  await git("add", "-A");
  await git("commit", "-qm", message);
};

/** The test project as an older generator would have written it. */
async function createdByOlderGenerator(change: () => Promise<void> = async () => {}) {
  await git("init", "-q");
  await change();
  await commit("initial commit");
}

beforeAll(async () => {
  generated = join(SMOKE_DIR, "update-command");
  await fs.remove(generated);
  const created = await create(generated, {
    frontend: ["tanstack-router"],
    backend: "hono",
    runtime: "bun",
    database: "sqlite",
    orm: "drizzle",
    api: "trpc",
    auth: "none",
    payments: "none",
    dbSetup: "none",
    webDeploy: "none",
    serverDeploy: "none",
    addons: ["turborepo"],
    packageManager: "bun",
    install: false,
    git: false,
    directoryConflict: "overwrite",
    disableAnalytics: true,
  });
  if (created.isErr()) throw created.error;
  root = await mkdtemp(join(SMOKE_DIR, "update-command-"));
});

afterAll(() => fs.remove(root));

beforeEach(async () => {
  projectDir = await mkdtemp(join(root, "project-"));
  await fs.copy(generated, projectDir);
});

describe("update", () => {
  it("changes nothing in a project the current generator wrote", async () => {
    await createdByOlderGenerator();
    expect(await update({ projectDir })).toMatchObject({ success: true, updated: false });
    expect(await git("status", "--porcelain")).toBe("");
  });

  it("merges generator changes with the project's own, uncommitted", async () => {
    const current = await read(SERVER);
    await createdByOlderGenerator(async () => {
      await edit(SERVER, (content) => content.replace(/^import .*\n/u, ""));
      await edit("package.json", (content) => content.replace('"check-types"', '"types"'));
    });
    await edit(SERVER, (content) => `${content}\n// mine\n`);
    await edit("package.json", (content) =>
      content.replace('"scripts": {', '"scripts": {\n    "mine": "echo mine",'),
    );
    await commit("our work");

    const result = await update({ projectDir });

    expect(result).toMatchObject({ success: true, updated: true, conflicts: [], keptValues: [] });
    expect(await read(SERVER)).toBe(`${current}\n// mine\n`);
    const { scripts } = JSON.parse(await read("package.json"));
    expect(scripts).toMatchObject({ mine: "echo mine", "check-types": expect.any(String) });
    expect(scripts.types).toBeUndefined();
    // Undone in one step until it is committed.
    await git("merge", "--abort");
    expect(await read(SERVER)).not.toBe(`${current}\n// mine\n`);
  });

  it("leaves conflicts to resolve, and builds the next update on this one", async () => {
    await createdByOlderGenerator(() =>
      edit(HOME_PAGE, (content) => content.replaceAll("API", "Old")),
    );
    await edit(HOME_PAGE, (content) => content.replaceAll("Old", "Mine"));
    await commit("our work");

    expect((await update({ projectDir, dryRun: true })).conflicts).toEqual([HOME_PAGE]);
    expect(await git("status", "--porcelain")).toBe("");
    expect((await update({ projectDir })).conflicts).toEqual([HOME_PAGE]);

    await git("checkout", "--ours", HOME_PAGE);
    await git("commit", "--all", "--no-edit");
    expect(await update({ projectDir })).toMatchObject({ updated: false });
    expect(await read(HOME_PAGE)).toContain("Mine");
  });

  it("keeps deleted files deleted, and reports files it no longer generates", async () => {
    await createdByOlderGenerator(async () => {
      await edit(REMOVED, (content) => `${content}\n// older\n`);
      await edit(SERVER, (content) => `${content}\n// older\n`);
      await fs.writeFile(join(projectDir, "retired.config.ts"), "export {};\n");
    });
    await fs.remove(join(projectDir, REMOVED));
    await commit("our work");

    const result = await update({ projectDir });

    expect(result).toMatchObject({ conflicts: [], staleFiles: ["retired.config.ts"] });
    expect(await fs.pathExists(join(projectDir, REMOVED))).toBe(false);
    expect(await fs.pathExists(join(projectDir, "retired.config.ts"))).toBe(true);
  });

  it("refuses work in progress and histories without the generated project", async () => {
    // The test folder is inside this repository, whose root is not the project.
    expect((await update({ projectDir })).error).toMatch(/git repository/u);

    await edit("bts.jsonc", (content) =>
      content.replace(/"createdAt": "[^"]+"/u, '"createdAt": "2020-01-01T00:00:00.000Z"'),
    );
    await createdByOlderGenerator();
    expect((await update({ projectDir })).error).toContain("--base");
    expect((await update({ projectDir, base: "HEAD" })).success).toBe(true);

    await edit(SERVER, (content) => `${content}\n`);
    expect((await update({ projectDir, base: "HEAD" })).error).toContain("Commit or stash");
  });
});
