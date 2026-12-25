import { describe, expect, it } from "bun:test";

import { mergeJson, parseJsonObject } from "../src/utils/json-merge";

describe("mergeJson", () => {
  it("combines entries both sides added next to each other", () => {
    const { value, conflicts } = mergeJson(
      { dependencies: { a: "1", z: "1" } },
      { dependencies: { a: "1", mine: "1", z: "1" } },
      { dependencies: { a: "2", generated: "1", z: "1" } },
    );
    expect(Object.entries(value.dependencies!)).toEqual([
      ["a", "2"],
      ["generated", "1"],
      ["mine", "1"],
      ["z", "1"],
    ]);
    expect(conflicts).toEqual([]);
  });

  it("removes what the generator dropped, unless the project changed it", () => {
    const base = { scripts: { old: "x", changed: "x" } };
    const { value, conflicts } = mergeJson(
      base,
      { scripts: { old: "x", changed: "mine" } },
      { scripts: {} },
    );
    expect(value).toEqual({ scripts: { changed: "mine" } });
    expect(conflicts).toEqual([{ path: "scripts.changed", ours: "mine", theirs: undefined }]);
  });

  it("does not bring back what the project removed", () => {
    const base = { scripts: { build: "x", lint: "x" } };
    expect(
      mergeJson(base, { scripts: { build: "x" } }, { scripts: { build: "y", lint: "x" } }).value,
    ).toEqual({ scripts: { build: "y" } });
  });

  it("merges lists and keeps the project's value where both changed one", () => {
    const { value, conflicts } = mergeJson(
      { files: ["a", "b"], target: "es5" },
      { files: ["a", "b", "mine"], target: "es2020" },
      { files: ["a", "c"], target: "es2024" },
    );
    expect(value).toEqual({ files: ["a", "mine", "c"], target: "es2020" });
    expect(conflicts.map(({ path }) => path)).toEqual(["target"]);
  });

  it("leaves files with comments to git", () => {
    expect(parseJsonObject('{ "a": 1 } // note')).toBeUndefined();
    expect(parseJsonObject("[]")).toBeUndefined();
  });
});
