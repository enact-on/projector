import { describe, expect, test } from "bun:test";

import type { ProjectConfig } from "@better-t-stack/types";

import { loadTemplates } from "../src/core/template-reader";
import { VirtualFileSystem } from "../src/core/virtual-fs";
import { processAuthTemplates } from "../src/template-handlers/auth";

function config(shadcn: ProjectConfig["shadcn"]): ProjectConfig {
  return {
    projectName: "demo",
    projectDir: "/tmp/demo",
    relativePath: "demo",
    database: "sqlite",
    orm: "drizzle",
    backend: "hono",
    runtime: "bun",
    frontend: ["tanstack-router"],
    addons: ["turborepo", "auth-admin"],
    examples: [],
    auth: "better-auth",
    payments: "none",
    emailRenderer: "none",
    emailDeploy: "none",
    i18n: "none",
    git: false,
    packageManager: "bun",
    install: false,
    dbSetup: "none",
    api: "trpc",
    webDeploy: "none",
    serverDeploy: "none",
    shadcn,
  };
}

async function renderAuth(shadcn: ProjectConfig["shadcn"]): Promise<string> {
  const vfs = new VirtualFileSystem();
  await processAuthTemplates(vfs, await loadTemplates(), config(shadcn));
  return [
    "apps/web/src/components/sign-in-form.tsx",
    "apps/web/src/components/auth/admin-users.tsx",
  ]
    .map((path) => vfs.readFile(path) ?? "")
    .join("\n");
}

describe("shadcn Button disabled prop per base", () => {
  test("React Aria buttons take isDisabled", async () => {
    const output = await renderAuth({ preset: "vega", base: "react-aria" });
    expect(output).toContain("isDisabled={");
    expect(output).not.toMatch(/<Button[^>]*\sdisabled=/);
  });

  test("Base UI, Radix and the default keep the native disabled prop", async () => {
    for (const shadcn of [undefined, { preset: "vega", base: "radixui" as const }]) {
      const output = await renderAuth(shadcn);
      expect(output).toContain("disabled={");
      expect(output).not.toContain("isDisabled");
      expect(output).not.toContain("disabledProp");
    }
  });
});
