import { afterEach, describe, expect, it } from "bun:test";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { parse } from "jsonc-parser";

import {
  adaptBiomeConfigToScaffold,
  pinLatestDependencies,
} from "../src/helpers/addons/ultracite-setup";

const dir = path.join(import.meta.dir, "..", ".smoke", "ultracite-biome-config");

afterEach(() => rm(dir, { recursive: true, force: true }));

describe("adaptBiomeConfigToScaffold", () => {
  it("turns off the scaffold-incompatible rules and keeps existing overrides", async () => {
    await mkdir(dir, { recursive: true });
    await writeFile(
      path.join(dir, "biome.jsonc"),
      `{
  // Ultracite presets
  "extends": ["ultracite/biome/core"],
  "overrides": [{ "includes": ["scripts/**"], "linter": { "enabled": false } }]
}
`,
    );

    await adaptBiomeConfigToScaffold(dir);

    const text = await readFile(path.join(dir, "biome.jsonc"), "utf8");
    expect(text).toContain("// Ultracite presets");
    const config = parse(text);
    expect(config.extends).toEqual(["ultracite/biome/core"]);
    expect(config.linter.rules.performance.noJsxPropsBind).toBe("off");
    expect(config.overrides.map((o: { includes: string[] }) => o.includes)).toEqual([
      ["scripts/**"],
      ["packages/ui/src/components/**"],
      ["tools/oxlint/anti-slop/**"],
      ["**/public/OneSignalSDK*.js"],
      ["**/test/**", "**/*.test.ts", "**/*.test.tsx", "**/e2e/**"],
    ]);
  });

  it("leaves the vendored anti-slop rules unlinted and unformatted, as published", async () => {
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, "biome.jsonc"), "{}\n");
    await adaptBiomeConfigToScaffold(dir);
    const config = parse(await readFile(path.join(dir, "biome.jsonc"), "utf8"));
    const vendored = config.overrides.find((o: { includes: string[] }) =>
      o.includes.includes("tools/oxlint/anti-slop/**"),
    );
    expect(vendored).toEqual({
      includes: ["tools/oxlint/anti-slop/**"],
      linter: { enabled: false },
      formatter: { enabled: false },
      assist: { enabled: false },
    });
  });

  it("does nothing without a biome.jsonc", async () => {
    await mkdir(dir, { recursive: true });
    await adaptBiomeConfigToScaffold(dir);
    expect(await Bun.file(path.join(dir, "biome.jsonc")).exists()).toBe(false);
  });
});

describe("pinLatestDependencies", () => {
  it("replaces the git hook integration's latest with the pinned version", async () => {
    await mkdir(dir, { recursive: true });
    await writeFile(
      path.join(dir, "package.json"),
      JSON.stringify({
        devDependencies: { lefthook: "latest", ultracite: "8.3.2", "not-a-known-tool": "latest" },
      }),
    );

    await pinLatestDependencies(dir);

    const pkg = JSON.parse(await readFile(path.join(dir, "package.json"), "utf8"));
    expect(pkg.devDependencies.lefthook).not.toBe("latest");
    expect(pkg.devDependencies.lefthook).toMatch(/^\^?\d/);
    expect(pkg.devDependencies.ultracite).toBe("8.3.2");
    expect(pkg.devDependencies["not-a-known-tool"]).toBe("latest");
  });
});
