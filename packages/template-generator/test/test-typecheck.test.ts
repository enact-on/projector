import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../src/core/json-types";
import { VirtualFileSystem } from "../src/core/virtual-fs";
import { processTestTypecheck } from "../src/processors/test-typecheck";

function vfsWith(files: Record<string, string>): VirtualFileSystem {
  const vfs = new VirtualFileSystem();
  for (const [path, content] of Object.entries(files)) vfs.writeFile(path, content);
  return vfs;
}

const json = (value: JsonValue) => JSON.stringify(value);

function readJson<T>(vfs: VirtualFileSystem, path: string): T {
  const value = vfs.readJson<T>(path);
  if (value === undefined) throw new Error(`Missing ${path}`);
  return value;
}

interface TsConfig {
  extends?: string;
  compilerOptions?: { composite?: boolean; noEmit?: boolean };
  include?: string[];
  exclude?: string[];
}

describe("processTestTypecheck", () => {
  test("gives a declaration-emitting package a test config for its tests and configs", () => {
    const vfs = vfsWith({
      "packages/api/package.json": json({ scripts: { "check-types": "tsc -b" } }),
      "packages/api/tsconfig.json": json({
        compilerOptions: { composite: true, emitDeclarationOnly: true },
        include: ["src/**/*.ts"],
        exclude: ["src/**/*.test.ts"],
      }),
      "packages/api/src/index.ts": "",
      "packages/api/src/routers/index.test.ts": "",
      "packages/api/vitest.config.ts": "",
      "packages/api/dist/index.d.ts": "",
    });
    processTestTypecheck(vfs);

    const config = readJson<TsConfig>(vfs, "packages/api/tsconfig.test.json");
    expect(config.extends).toBe("./tsconfig.json");
    expect(config.compilerOptions).toMatchObject({ composite: false, noEmit: true });
    expect(config.include).toEqual(["src/**/*.ts", "vitest.config.ts"]);
    expect(config.exclude).not.toContain("src/**/*.test.ts");
    expect(
      readJson<{ scripts: Record<string, string> }>(vfs, "packages/api/package.json").scripts[
        "check-types"
      ],
    ).toBe("tsc -b && tsc -p tsconfig.test.json");
    // The build config still leaves the tests out of the emitted declarations.
    expect(readJson<TsConfig>(vfs, "packages/api/tsconfig.json").exclude).toEqual([
      "src/**/*.test.ts",
    ]);
  });

  test("keeps the project references, so tests see built packages as the build does", () => {
    // Without them tsc follows imports into the sources of packages/auth and on into
    // packages/email's .tsx templates, which the api package does not compile with JSX.
    const vfs = vfsWith({
      "packages/api/package.json": json({ scripts: { "check-types": "tsc -b" } }),
      "packages/api/tsconfig.json": json({
        compilerOptions: { composite: true, emitDeclarationOnly: true },
        include: ["src/**/*.ts"],
        references: [{ path: "../db" }, { path: "../auth" }],
      }),
      "packages/api/src/index.ts": "",
      "packages/api/vitest.config.ts": "",
    });
    processTestTypecheck(vfs);

    expect(
      readJson<{ references?: { path: string }[] }>(vfs, "packages/api/tsconfig.test.json")
        .references,
    ).toEqual([{ path: "../db" }, { path: "../auth" }]);
  });

  test("widens the include of a workspace that does not emit", () => {
    const vfs = vfsWith({
      "packages/i18n/package.json": json({ scripts: { "check-types": "tsc --noEmit" } }),
      "packages/i18n/tsconfig.json": json({ compilerOptions: { noEmit: true }, include: ["src"] }),
      "packages/i18n/src/index.ts": "",
      "packages/i18n/scripts/compile.ts": "",
      "packages/i18n/test/format.test.ts": "",
    });
    processTestTypecheck(vfs);

    expect(vfs.exists("packages/i18n/tsconfig.test.json")).toBe(false);
    expect(readJson<TsConfig>(vfs, "packages/i18n/tsconfig.json").include).toEqual([
      "src",
      "scripts/**/*",
      "test/**/*",
    ]);
  });

  test("keeps exclusions that hide other files", () => {
    const vfs = vfsWith({
      "apps/web/package.json": json({ scripts: { "check-types": "svelte-check" } }),
      "apps/web/tsconfig.json": json({ include: ["src", "*"], exclude: ["src/service-worker"] }),
      "apps/web/src/lib/index.ts": "",
      "apps/web/e2e/home.spec.ts": "",
    });
    processTestTypecheck(vfs);

    const config = readJson<TsConfig>(vfs, "apps/web/tsconfig.json");
    expect(config.include).toEqual(["src", "*", "e2e/**/*"]);
    expect(config.exclude).toEqual(["src/service-worker"]);
  });

  test("keeps a deliberate exclusion of a non-test file", () => {
    const tsconfig = {
      compilerOptions: { noEmit: true },
      include: ["**/*.ts"],
      exclude: ["./node_modules", "./worker.ts"],
    };
    const vfs = vfsWith({
      "apps/web/package.json": json({ scripts: { "check-types": "tsc --noEmit" } }),
      "apps/web/tsconfig.json": json(tsconfig),
      "apps/web/worker.ts": "",
      "apps/web/src/app.ts": "",
    });
    processTestTypecheck(vfs);
    expect(readJson<TsConfig>(vfs, "apps/web/tsconfig.json")).toEqual(tsconfig);
  });

  test("leaves workspaces that already cover everything, or inherit their include, alone", () => {
    const files = {
      "apps/server/package.json": json({ scripts: { "check-types": "tsc --noEmit" } }),
      "apps/server/tsconfig.json": json({ extends: "../../tsconfig.base.json" }),
      "apps/server/src/index.test.ts": "",
      "packages/ui/package.json": json({ scripts: { "check-types": "tsc --noEmit" } }),
      "packages/ui/tsconfig.json": json({ include: ["src/**/*.ts", "src/**/*.tsx"] }),
      "packages/ui/src/button.tsx": "",
      "packages/ui/node_modules/x/index.ts": "",
    };
    const vfs = vfsWith(files);
    processTestTypecheck(vfs);

    for (const [path, content] of Object.entries(files)) {
      // Their check only becomes incremental.
      if (!path.endsWith("package.json")) expect(vfs.readFile(path)).toBe(content);
    }
    expect(vfs.getAllFiles().some((file) => file.endsWith("tsconfig.test.json"))).toBe(false);
  });

  test("makes plain checks incremental and leaves declaration builds as they are", () => {
    const vfs = vfsWith({
      "apps/web/package.json": json({
        scripts: { "check-types": "tsc -b ../../packages/api && next typegen && tsc --noEmit" },
      }),
      "packages/api/package.json": json({ scripts: { "check-types": "tsc -b" } }),
    });
    processTestTypecheck(vfs);
    const script = (path: string) =>
      vfs.readJson<{ scripts: Record<string, string> }>(path)?.scripts["check-types"];

    expect(script("apps/web/package.json")).toMatch(
      /^tsc -b \S+ && next typegen && tsc --noEmit --incremental --tsBuildInfoFile node_modules\/\.cache\//,
    );
    expect(script("packages/api/package.json")).toBe("tsc -b");
  });
});
