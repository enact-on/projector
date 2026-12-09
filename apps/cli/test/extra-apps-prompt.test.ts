import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";

import * as clack from "@clack/prompts";

import { promptExtraApps } from "../src/prompts/extra-apps";
import * as navigable from "../src/prompts/navigable";
import type { ProjectConfig } from "../src/types";

const baseConfig: ProjectConfig = {
  projectName: "acme",
  projectDir: "/virtual/p",
  relativePath: ".",
  database: "sqlite",
  orm: "drizzle",
  backend: "hono",
  runtime: "bun",
  frontend: ["react-router"],
  addons: [],
  examples: [],
  auth: "none",
  payments: "none",
  i18n: "none",
  emailRenderer: "none",
  emailDeploy: "none",
  git: false,
  packageManager: "bun",
  install: false,
  dbSetup: "none",
  api: "orpc",
  webDeploy: "none",
  serverDeploy: "none",
};

afterEach(() => mock.restore());

describe("promptExtraApps", () => {
  it("adds a backend with its own runtime and turns on Turborepo", async () => {
    const confirms = [true, false];
    spyOn(navigable, "navigableConfirm").mockImplementation(async () => confirms.shift() ?? false);
    const selects = ["backend", "fastify", "node"];
    spyOn(navigable, "navigableSelect").mockImplementation(async () => selects.shift() as never);
    spyOn(clack, "text").mockImplementation(async () => "jobs");

    const result = await promptExtraApps(baseConfig);

    expect(result.extraApps).toEqual([
      { kind: "backend", name: "jobs", backend: "fastify", runtime: "node" },
    ]);
    expect(result.config.addons).toContain("turborepo");
  });

  it("adds nothing when the answer is no", async () => {
    spyOn(navigable, "navigableConfirm").mockImplementation(async () => false);

    const result = await promptExtraApps(baseConfig);

    expect(result.extraApps).toEqual([]);
    expect(result.config).toBe(baseConfig);
  });
});
