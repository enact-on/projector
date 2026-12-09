import { afterEach, describe, expect, it } from "bun:test";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { parse } from "jsonc-parser";

import { adaptBiomeConfigToScaffold } from "../src/helpers/addons/ultracite-setup";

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
    ]);
  });

  it("does nothing without a biome.jsonc", async () => {
    await mkdir(dir, { recursive: true });
    await adaptBiomeConfigToScaffold(dir);
    expect(await Bun.file(path.join(dir, "biome.jsonc")).exists()).toBe(false);
  });
});
