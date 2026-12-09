import { describe, expect, it } from "bun:test";

import type { ProjectConfig } from "@better-t-stack/types";

import { generateReproducibleCommand } from "../src/utils/reproducible-command";

function baseConfig(overrides: Partial<ProjectConfig> = {}): ProjectConfig {
  return {
    projectName: "demo",
    projectDir: "/tmp/demo",
    relativePath: "demo",
    database: "postgres",
    orm: "drizzle",
    backend: "hono",
    runtime: "bun",
    frontend: ["tanstack-router"],
    addons: ["turborepo", "auth-admin", "auth-organization"],
    auth: "better-auth",
    payments: "none",
    i18n: "none",
    git: true,
    packageManager: "bun",
    install: false,
    dbSetup: "none",
    api: "trpc",
    webDeploy: "none",
    serverDeploy: "none",
    ...overrides,
  };
}

describe("reproducible command for user types and row-level security", () => {
  it("repeats the user types as JSON and the RLS flag", () => {
    const userRoles = [{ name: "admin" }, { name: "vendor", profileTable: true, apps: ["web"] }];
    const command = generateReproducibleCommand(baseConfig({ userRoles, rls: true }));

    // One quoted JSON object per type, as the CLI's --user-roles option reads them.
    const values = command.match(/--user-roles((?: '[^']+')+)/)?.[1] ?? "";
    expect([...values.matchAll(/'([^']+)'/g)].map((match) => JSON.parse(match[1] ?? ""))).toEqual(
      userRoles,
    );
    expect(command).toContain("--rls");
  });

  it("leaves both flags out by default", () => {
    const command = generateReproducibleCommand(baseConfig());

    expect(command).not.toContain("--user-roles");
    expect(command).not.toContain("--rls");
  });
});
