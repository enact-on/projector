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
    // The editor writes the same line ends, so a file made on Windows passes the formatter.
    expect(files.get(".editorconfig")?.split("\n")).toContain("end_of_line = lf");
    expect(files.has("_editorconfig")).toBe(false);
    // Every TanStack Router app writes its own route tree, not only apps/web.
    expect(files.get(".gitignore")?.split("\n")).toContain("**/src/routeTree.gen.ts");
  });

  it.each(["native-bare", "native-uniwind", "native-unistyles"] as const)(
    "makes every app an ES module, with CommonJS native configs as .cjs (%s)",
    async (mobile) => {
      const result = await createVirtual({
        projectName: "esm-apps",
        packageManager: "pnpm",
        install: false,
        git: false,
        frontend: ["next", mobile],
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

      for (const app of ["web", "native", "server"]) {
        const manifest = JSON.parse(files.get(`apps/${app}/package.json`) ?? "{}");
        expect({ app, type: manifest.type }).toEqual({ app, type: "module" });
      }
      for (const config of ["metro.config", "babel.config"]) {
        expect(files.has(`apps/native/${config}.js`)).toBe(false);
        expect(files.get(`apps/native/${config}.cjs`)).toContain("module.exports");
      }
      expect(files.get("apps/native/babel.config.cjs")).toContain(
        'require("./babel-plugins/hermes-async-arrow-rest-params.cjs")',
      );
      expect(files.has("apps/native/babel-plugins/hermes-async-arrow-rest-params.cjs")).toBe(true);
    },
  );
});
