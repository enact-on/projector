import { describe, expect, it } from "bun:test";

import { createVirtual } from "../src/index";
import { collectFiles } from "./setup";

type CreateOptions = Parameters<typeof createVirtual>[0];

const fullConfig = {
  projectName: "readme-test",
  packageManager: "pnpm",
  install: false,
  git: false,
  payments: "stripe",
  auth: "better-auth",
  api: "orpc",
  database: "postgres",
  orm: "drizzle",
  dbSetup: "none",
  webDeploy: "none",
  serverDeploy: "none",
  frontend: ["tanstack-router"],
  backend: "hono",
  runtime: "node",
  addons: ["turborepo", "auth-organization", "auth-social", "auth-emails", "knip", "env-check"],
} satisfies Partial<CreateOptions>;

const minimalConfig = {
  ...fullConfig,
  payments: "none",
  auth: "none",
  api: "none",
  database: "none",
  orm: "none",
  backend: "none",
  runtime: "none",
  addons: ["turborepo"],
} satisfies Partial<CreateOptions>;

async function readme(config: Partial<CreateOptions>) {
  const result = await createVirtual(config as CreateOptions);
  if (result.isErr()) throw result.error;
  const content = collectFiles(result.value.root, result.value.root.path).get("README.md");
  if (content === undefined) throw new Error("Missing README.md");
  return content;
}

function section(markdown: string, heading: string) {
  const start = markdown.indexOf(`## ${heading}\n`);
  if (start === -1) return undefined;
  const end = markdown.indexOf("\n## ", start + 1);
  return markdown.slice(start, end === -1 ? undefined : end);
}

describe("README", () => {
  it("has each section once and no runs of blank lines", async () => {
    const content = await readme(fullConfig);
    expect(content.match(/^## UI Customization$/gm)).toHaveLength(1);
    expect(content).not.toContain("\n\n\n");
    expect(content).toMatch(/[^\n]\n$/);
  });

  it("runs bootstrap instead of listing manual database steps", async () => {
    const content = await readme(fullConfig);
    const gettingStarted = section(content, "Getting Started") ?? "";
    expect(gettingStarted).toContain("pnpm run bootstrap [database-url]");
    expect(section(content, "Database Setup")).not.toContain("Make sure you have");
    expect(section(content, "Authentication")).toContain("`bootstrap` creates the auth tables");
  });

  it("lists optional variables with what happens while they are empty", async () => {
    const settings = section(await readme(fullConfig), "Optional Settings") ?? "";
    expect(settings).toContain("| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | server |");
    expect(settings).toContain("| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | server |");
    expect(settings).toContain("`RESEND_API_KEY`");
    // Required variables are not optional settings.
    expect(settings).not.toContain("BETTER_AUTH_SECRET");
    expect(settings).not.toContain("DATABASE_URL");
  });

  it("names only the quality gates the project has scripts for", async () => {
    const full = section(await readme(fullConfig), "Quality Gates") ?? "";
    expect(full).toContain("`pnpm run lint:unused`");
    expect(full).toContain("`pnpm run env:check:examples`");
    expect(full).not.toContain("lint:architecture");
    const minimal = section(await readme(minimalConfig), "Quality Gates") ?? "";
    expect(minimal).toContain("`pnpm run check-types`");
    expect(minimal).not.toContain("lint:unused");
  });

  it("builds the go-live checklist from the stack", async () => {
    const full = section(await readme(fullConfig), "Going Live") ?? "";
    expect(full).toContain("`BETTER_AUTH_SECRET`");
    expect(full).toContain("<server URL>/api/auth/stripe/webhook");
    expect(full).toContain("db:migrate:deploy");
    expect(full).toContain("timezone TO 'UTC'");
    const minimal = await readme(minimalConfig);
    expect(minimal).not.toContain("## Optional Settings");
    expect(section(minimal, "Going Live") ?? "").not.toContain("BETTER_AUTH_SECRET");
  });
});
