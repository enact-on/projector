import { expect } from "bun:test";
import path from "node:path";
import { parseEnv } from "node:util";

import { SQL } from "bun";
import fs from "fs-extra";

import { generateResource } from "../../src/index";
import { BROWSER_PROBE_END, BROWSER_PROBE_START, probeInBrowser } from "./browser";
import { dropDatabaseLogin, runCommand } from "./harness";
import type { SelectedBuildSample } from "./samples";

/** Uses the seeded demo data as its owner, then checks what a member may not do. */
const PROJECTS_PROBE = `${BROWSER_PROBE_START}
  const signIn = async (email) => {
    const page = await openPage();
    await page.goto(\`\${WEB_ORIGIN}/login\`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /already have an account/iu }).click();
    await page.locator("input[name=email]").fill(email);
    await page.locator("input[name=password]").fill("demo-password");
    await page.locator("form button[type=submit]").click();
    await page.getByText("Recent projects").waitFor();
    await page.getByRole("link", { name: "Projects", exact: true }).click();
    await page.getByText("Page 1 of 2").waitFor();
    return page;
  };

  const owner = await signIn("demo-owner@example.com");
  await owner.locator("input[type=search]").fill("security");
  await owner.keyboard.press("Enter");
  await owner.waitForURL("**/projects?search=security");
  await owner.getByText("Page 1 of 2").waitFor({ state: "detached" });
  await owner.getByRole("link", { name: "Security review" }).waitFor();
  await owner.goBack();
  await owner.getByText("Page 1 of 2").waitFor();

  await owner.getByText("New project").click();
  await owner.getByLabel("Name").fill("Launch party");
  await owner.getByText("Create project").click();
  await owner.getByRole("link", { name: "Launch party" }).click();
  await owner.getByLabel("Description").fill("Cake.");
  await owner.getByText("Save changes").click();
  await owner.waitForURL("**/projects");

  const member = await signIn("demo-member@example.com");
  await member.getByRole("link", { name: "Launch party" }).click();
  await member.getByText("Save changes").waitFor();
  if ((await member.getByLabel("Description").inputValue()) !== "Cake.") {
    throw new Error("The member does not see the saved description.");
  }
  if ((await member.getByText("Delete project").count()) > 0) {
    throw new Error("A member is offered to delete a project.");
  }

  await owner.getByRole("link", { name: "Launch party" }).click();
  await owner.getByRole("button", { name: "Delete", exact: true }).click();
  await owner.getByText("Yes, delete").click();
  await owner.waitForURL("**/projects");
  await owner.getByRole("link", { name: "Launch party" }).waitFor({ state: "detached" });
${BROWSER_PROBE_END}`;

/**
 * Adds resources with every field type to a new project, so its type checks, lints, tests and
 * build cover what `generate resource` writes.
 */
export async function generateResources(sample: SelectedBuildSample, projectDir: string) {
  if (!sample.checks.includes("example-feature")) return;
  const invoice = await generateResource({
    projectDir,
    name: "invoice",
    fields: [
      "title:string",
      "notes:text:optional",
      "amount:decimal",
      "discount:decimal:optional",
      "quantity:integer",
      "paid:boolean",
      "issued:date",
      "dueDate:date:optional",
      "status:draft/sent/past-due",
    ],
  });
  expect(invoice).toMatchObject({ success: true, manualSteps: [] });
  const teamNote = await generateResource({ projectDir, name: "team-note" });
  expect(teamNote).toMatchObject({ success: true, manualSteps: [] });
}

/**
 * Runs the feature's generated tests, which need no database server. With BTS_POSTGRES_URL it
 * also seeds a new database twice, and on a sample with Playwright uses the screens in a
 * browser as the demo accounts.
 */
export async function validateExampleFeature(sample: SelectedBuildSample, projectDir: string) {
  if (!sample.checks.includes("example-feature")) return;
  await runCommand(sample.name, path.join(projectDir, "packages/api"), sample.packageManager, [
    "run",
    "test",
  ]);

  const adminUrl = process.env.BTS_POSTGRES_URL;
  if (!adminUrl) {
    if (process.env.BTS_REQUIRE_POSTGRES === "1") {
      throw new Error(`[${sample.name}] the seed needs BTS_POSTGRES_URL`);
    }
    console.warn(`[${sample.name}] seed and browser checks skipped: set BTS_POSTGRES_URL`);
    return;
  }

  const databaseName = `bts_example_${sample.name.replaceAll("-", "_")}_${Date.now()}`;
  const databaseUrl = new URL(adminUrl);
  databaseUrl.pathname = `/${databaseName}`;
  const run = (...args: string[]) =>
    runCommand(sample.name, projectDir, sample.packageManager, ["run", ...args]);
  const envFile = path.join(
    projectDir,
    sample.config.backend === "self" ? "apps/web/.env" : "apps/server/.env",
  );

  const admin = new SQL(adminUrl);
  let login: string | undefined;
  try {
    await admin.unsafe(`CREATE DATABASE "${databaseName}"`);
    await run("bootstrap", databaseUrl.toString());
    const env = parseEnv(await fs.readFile(envFile, "utf8"));
    if (env.DATABASE_OWNER_URL) login = new URL(env.DATABASE_URL ?? "").username;
    // Seeding again replaces the demo data instead of adding to it.
    await run("db:seed");
    await run("db:seed");
    const db = new SQL(databaseUrl.toString());
    try {
      const [counts] = await db`
        SELECT (SELECT count(*)::int FROM organization) AS organizations,
               (SELECT count(*)::int FROM "user") AS users`;
      expect(counts).toEqual({ organizations: 1, users: 2 });
    } finally {
      await db.close();
    }
    if (sample.config.addons?.includes("playwright")) {
      await probeInBrowser(sample, projectDir, PROJECTS_PROBE);
    }
  } finally {
    await admin.unsafe(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
    await dropDatabaseLogin(admin, login);
    await admin.close();
  }
}
