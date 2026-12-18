import { describe, expect, it } from "bun:test";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const SCRIPTS_DIR = join(import.meta.dir, "../../../scripts");
// `rm -r` on a path built from a variable: `rm -rf "$dir"` deletes the wrong tree when the
// variable is empty, and agents' safety checks refuse it. `"${dir:?}"` stops the script instead.
const UNGUARDED_DELETE = /\brm\s+-[a-z]*r[a-z]*\s+[^\n#]*\$(?!\{[A-Za-z_][A-Za-z0-9_]*:\?)/u;

describe("repository shell scripts", () => {
  it("delete only through paths that stop when the variable is empty", async () => {
    const scripts = (await readdir(SCRIPTS_DIR)).filter((name) => name.endsWith(".sh"));
    expect(scripts.length).toBeGreaterThan(0);
    for (const name of scripts) {
      const lines = (await readFile(join(SCRIPTS_DIR, name), "utf8")).split("\n");
      for (const [index, line] of lines.entries()) {
        expect(UNGUARDED_DELETE.test(line), `${name}:${index + 1}: ${line.trim()}`).toBe(false);
      }
    }
  });
});
