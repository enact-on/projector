import { afterEach, describe, expect, it } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  getUltraciteFrameworks,
  readArchitectureLintPackages,
  restoreArchitectureLintPackages,
} from "../src/helpers/addons/ultracite-setup";

interface RootPackageJson {
  devDependencies?: Record<string, string>;
}

const dirs: string[] = [];

async function project(pkg: RootPackageJson) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "bts-ultracite-"));
  dirs.push(dir);
  await writeFile(path.join(dir, "package.json"), JSON.stringify(pkg));
  return dir;
}

async function devDependencies(dir: string) {
  const pkg = JSON.parse(await readFile(path.join(dir, "package.json"), "utf8")) as RootPackageJson;
  return pkg.devDependencies;
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("architecture lint packages around ultracite init", () => {
  it("puts back the packages ultracite init removed and keeps what it added", async () => {
    const dir = await project({
      devDependencies: {
        eslint: "^10.0.0",
        "@typescript-eslint/parser": "^8.0.0",
        "eslint-plugin-boundaries": "^7.0.0",
        "eslint-import-resolver-typescript": "^4.0.0",
        typescript: "^6.0.0",
      },
    });
    const before = await readArchitectureLintPackages(dir);

    // What `ultracite init --linter biome` leaves behind.
    await writeFile(
      path.join(dir, "package.json"),
      JSON.stringify({
        devDependencies: {
          "eslint-plugin-boundaries": "^7.0.0",
          typescript: "^6.0.0",
          ultracite: "^7.0.0",
        },
      }),
    );
    await restoreArchitectureLintPackages(dir, before);

    expect(await devDependencies(dir)).toEqual({
      "eslint-plugin-boundaries": "^7.0.0",
      typescript: "^6.0.0",
      ultracite: "^7.0.0",
      eslint: "^10.0.0",
      "@typescript-eslint/parser": "^8.0.0",
      "eslint-import-resolver-typescript": "^4.0.0",
    });
  });

  it("puts back the anti-slop addon's Oxlint, which ultracite init removes", async () => {
    const dir = await project({
      devDependencies: {
        "@oxlint/plugins": "^1.97.0",
        oxlint: "^1.97.0",
        typescript: "^6.0.0",
      },
    });
    const before = await readArchitectureLintPackages(dir);

    // What `ultracite init --linter biome` leaves behind (8.3.2).
    await writeFile(
      path.join(dir, "package.json"),
      JSON.stringify({
        devDependencies: {
          "@oxlint/plugins": "^1.97.0",
          typescript: "^6.0.0",
          ultracite: "8.3.2",
        },
      }),
    );
    await restoreArchitectureLintPackages(dir, before);

    expect(await devDependencies(dir)).toEqual({
      "@oxlint/plugins": "^1.97.0",
      typescript: "^6.0.0",
      ultracite: "8.3.2",
      oxlint: "^1.97.0",
    });
  });

  it("adds nothing when the boundaries addon is not selected", async () => {
    const dir = await project({ devDependencies: { typescript: "^6.0.0" } });
    const before = await readArchitectureLintPackages(dir);
    expect(before).toEqual([]);

    await writeFile(
      path.join(dir, "package.json"),
      JSON.stringify({ devDependencies: { ultracite: "^7.0.0" } }),
    );
    await restoreArchitectureLintPackages(dir, before);

    expect(await devDependencies(dir)).toEqual({ ultracite: "^7.0.0" });
  });
});

describe("getUltraciteFrameworks", () => {
  it("covers extra apps, the test runners and the ORM", () => {
    const frameworks = getUltraciteFrameworks({
      frontend: ["tanstack-router", "native-bare"],
      extraApps: [
        { kind: "frontend", name: "admin", frontend: "next" },
        { kind: "backend", name: "worker", backend: "hono" },
      ],
      addons: ["vitest", "playwright", "turborepo"],
      orm: "drizzle",
    });
    expect([...frameworks].sort()).toEqual([
      "drizzle",
      "next",
      "playwright",
      "react",
      "tanstack",
      "vitest",
    ]);
  });

  it("adds no tool presets the project does not use", () => {
    expect(getUltraciteFrameworks({ frontend: ["svelte"], addons: [], orm: "prisma" })).toEqual([
      "svelte",
    ]);
  });
});
