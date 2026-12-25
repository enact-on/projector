import { beforeAll, describe, expect, it } from "bun:test";
import { join } from "node:path";

import fs from "fs-extra";

import { create, generateResource } from "../src/index";
import { SMOKE_DIR } from "./setup";

const projectDir = join(SMOKE_DIR, "generate-resource");
const read = (file: string) => fs.readFile(join(projectDir, file), "utf8");

beforeAll(async () => {
  await fs.remove(projectDir);
  const created = await create(projectDir, {
    frontend: ["next"],
    backend: "hono",
    runtime: "bun",
    database: "postgres",
    orm: "drizzle",
    api: "orpc",
    auth: "better-auth",
    payments: "none",
    dbSetup: "none",
    webDeploy: "none",
    serverDeploy: "none",
    i18n: "i18next",
    i18nOptions: { sourceLocale: "en", locales: ["en", "fr"], translateSkill: false },
    addons: ["turborepo", "vitest", "auth-organization", "example-feature"],
    packageManager: "bun",
    install: false,
    git: false,
    directoryConflict: "overwrite",
    disableAnalytics: true,
  });
  if (created.isErr()) throw created.error;
});

describe("generate resource", () => {
  it("lists its changes on a dry run without making them", async () => {
    const result = await generateResource({ projectDir, name: "invoice", dryRun: true });
    expect(result.success).toBe(true);
    expect(result.updatedFiles).toContain("packages/auth/src/permissions.ts");
    expect(await fs.pathExists(join(projectDir, "packages/db/src/schema/invoices.ts"))).toBe(false);
  });

  it("adds the resource to the API, permissions, navigation and catalog", async () => {
    const result = await generateResource({
      projectDir,
      name: "invoice",
      fields: ["title:string", "status:draft/sent"],
    });

    expect(result).toMatchObject({ success: true, manualSteps: [] });
    expect(await read("packages/api/src/routers/index.ts")).toContain("invoices: invoicesRouter,");
    expect(await read("packages/auth/src/permissions.ts")).toContain("invoice: [");
    expect(await read("apps/web/src/components/app-shell.tsx")).toContain('href: "/invoices"');
    const catalog = JSON.parse(await read("packages/i18n/locales/en/common.json"));
    expect(catalog).toMatchObject({ "New invoice": "New invoice", Draft: "Draft" });
  });

  it("refuses to generate the same resource twice", async () => {
    const before = await read("packages/api/src/routers/index.ts");
    const result = await generateResource({ projectDir, name: "invoice" });
    expect(result.success).toBe(false);
    expect(result.error).toContain("Already in the project");
    expect(await read("packages/api/src/routers/index.ts")).toBe(before);
  });
});
