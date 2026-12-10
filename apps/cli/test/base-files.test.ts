import { describe, expect, it } from "bun:test";

import { createVirtual } from "../src/index";
import { collectFiles } from "./setup";

describe("base project files", () => {
  it("checks out text files with LF on every platform", async () => {
    const result = await createVirtual({
      projectName: "base-files",
      packageManager: "pnpm",
      install: false,
      git: false,
      frontend: ["tanstack-router"],
      backend: "hono",
      runtime: "node",
      database: "none",
      orm: "none",
      api: "none",
      auth: "none",
      payments: "none",
      dbSetup: "none",
      webDeploy: "none",
      serverDeploy: "none",
      addons: ["turborepo"],
    } as Parameters<typeof createVirtual>[0]);
    if (result.isErr()) throw result.error;
    const files = collectFiles(result.value.root, result.value.root.path);

    expect(files.get(".gitattributes")).toContain("* text=auto eol=lf");
    expect(files.has("_gitattributes")).toBe(false);
  });
});
