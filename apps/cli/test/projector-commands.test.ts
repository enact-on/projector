import { describe, expect, it } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { parse } from "jsonc-parser";

import type { PackageManager } from "../src/types";
import { getCliSubcommandCommand, toRunnableCommand } from "../src/utils/cli-invocation";
import { expectSuccess, runCreateTest } from "./test-utils";

// Projector is not on npm: `create-better-t-stack@latest` installs upstream Better-T-Stack,
// which drops every Projector feature. The README runs the built CLI from a clone.
const PROJECTOR_CLI = "node /path/to/projector/apps/cli/dist/cli.mjs";
const UPSTREAM = /create[- ]better-t-stack@latest/;

async function btsConfig(packageManager: PackageManager) {
  const created = await runCreateTest({
    projectName: `projector-commands-${packageManager}`,
    packageManager,
    addons: ["turborepo"],
  });
  expectSuccess(created);
  return readFile(join(created.projectDir, "bts.jsonc"), "utf8");
}

describe("commands printed for Projector, not upstream Better-T-Stack", () => {
  it.each(["npm", "pnpm", "bun"] as const)(
    "writes Projector commands into bts.jsonc (%s)",
    async (packageManager) => {
      const content = await btsConfig(packageManager);
      expect(content).not.toMatch(UPSTREAM);
      expect(content).toContain(`// Add addons: ${PROJECTOR_CLI} add`);

      const { reproducibleCommand } = parse(content) as { reproducibleCommand: string };
      expect(reproducibleCommand.startsWith(`${PROJECTOR_CLI} create `)).toBe(true);
      expect(reproducibleCommand).toContain(`--package-manager ${packageManager}`);
    },
  );

  it("prints the path of the clone that is running, in the terminal only", () => {
    const command = `${PROJECTOR_CLI} history`;
    expect(toRunnableCommand(command, "/work/projector/apps/cli/dist/cli.mjs")).toBe(
      "node /work/projector/apps/cli/dist/cli.mjs history",
    );
    expect(toRunnableCommand(command, "D:\\AI Coditor\\projector\\apps\\cli\\dist\\cli.mjs")).toBe(
      'node "D:\\AI Coditor\\projector\\apps\\cli\\dist\\cli.mjs" history',
    );
    // Used as a library, the running script is not the CLI.
    expect(toRunnableCommand(command, "/app/server.js")).toBe(command);
  });

  it("prints the history command for Projector", () => {
    expect(getCliSubcommandCommand("history")).toBe(`${PROJECTOR_CLI} history`);
  });
});
