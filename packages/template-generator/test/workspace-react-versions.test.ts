import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

import { alignWithProjectVersions } from "../src/generators/workspace-app-wiring";

const TEMPLATES = join(import.meta.dir, "..", "templates");
const REACT_PACKAGES = ["react", "react-dom", "@types/react", "@types/react-dom"] as const;

function* packageTemplates(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* packageTemplates(path);
    else if (/^package\.json(?:\.hbs)?$/.test(entry.name)) yield path;
  }
}

describe("React versions", () => {
  test("every web app and package template pins the same React range", () => {
    const seen = new Map<string, Map<string, string[]>>();
    for (const path of packageTemplates(TEMPLATES)) {
      // Expo templates pin the React version their SDK was built with.
      if (relative(TEMPLATES, path).startsWith("frontend/native/")) continue;
      const content = readFileSync(path, "utf8");
      for (const name of REACT_PACKAGES) {
        const match = new RegExp(`"${name.replace("/", "\\/")}": "([^"]+)"`).exec(content);
        if (!match?.[1]) continue;
        const versions = seen.get(name) ?? new Map<string, string[]>();
        versions.set(match[1], [...(versions.get(match[1]) ?? []), relative(TEMPLATES, path)]);
        seen.set(name, versions);
      }
    }
    for (const [name, versions] of seen) {
      expect({ name, versions: [...versions.keys()] }).toEqual({
        name,
        versions: [[...versions.keys()][0]],
      });
    }
  });
});

describe("alignWithProjectVersions", () => {
  const existing = new Map([
    ["package.json", JSON.stringify({ devDependencies: { turbo: "^2.11.14" } })],
    [
      "apps/native/package.json",
      JSON.stringify({
        dependencies: { expo: "~56.0.0", react: "19.3.0" },
        devDependencies: { typescript: "~6.0.3" },
      }),
    ],
    [
      "apps/web/package.json",
      JSON.stringify({
        dependencies: { react: "^19.3.1" },
        devDependencies: { typescript: "^6.0.3" },
      }),
    ],
  ]);

  type Manifest = {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };

  function align(manifest: Manifest): Manifest {
    const files = new Map([["apps/new/package.json", JSON.stringify(manifest)]]);
    alignWithProjectVersions(
      (path) => files.get(path),
      (path, content) => files.set(path, content),
      ["apps/new"],
      existing,
    );
    return JSON.parse(files.get("apps/new/package.json") ?? "{}") as Manifest;
  }

  test("a new web app takes the web ranges, not the Expo SDK pins", () => {
    const aligned = align({
      dependencies: { react: "^19.2.0" },
      devDependencies: { typescript: "^6.0.0", turbo: "^2.0.0" },
    });
    expect(aligned.dependencies?.react).toBe("^19.3.1");
    expect(aligned.devDependencies?.typescript).toBe("^6.0.3");
    expect(aligned.devDependencies?.turbo).toBe("^2.11.14");
  });

  test("a new Expo app takes the existing Expo pins", () => {
    const aligned = align({
      dependencies: { expo: "~56.0.0", react: "19.2.0" },
      devDependencies: { typescript: "~6.0.0", turbo: "^2.0.0" },
    });
    expect(aligned.dependencies?.react).toBe("19.3.0");
    expect(aligned.devDependencies?.typescript).toBe("~6.0.3");
    expect(aligned.devDependencies?.turbo).toBe("^2.11.14");
  });
});
