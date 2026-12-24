import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";

import { displayPostInstallInstructions } from "../src/helpers/core/post-installation";
import type { ProjectConfig } from "../src/types";
import { SMOKE_DIR } from "./setup";

const baseConfig = {
  projectName: "next-steps",
  projectDir: join(SMOKE_DIR, "next-steps"),
  relativePath: "next-steps",
  database: "postgres",
  backend: "hono",
  runtime: "node",
  frontend: ["next"],
  addons: ["auth-emails"],
  auth: "better-auth",
  payments: "none",
  emailRenderer: "none",
  emailDeploy: "none",
  i18n: "none",
  git: false,
  packageManager: "pnpm",
  install: false,
  dbSetup: "none",
  orm: "drizzle",
  api: "trpc",
  webDeploy: "none",
  serverDeploy: "none",
} satisfies ProjectConfig;

afterEach(() => {
  mock.restore();
});

async function nextSteps(config: ProjectConfig, scripts: Record<string, string>) {
  await mkdir(config.projectDir, { recursive: true });
  await writeFile(join(config.projectDir, "package.json"), JSON.stringify({ scripts }));
  const stdout = spyOn(process.stdout, "write").mockImplementation(() => true);
  await displayPostInstallInstructions({ ...config, depsInstalled: false });
  const output = stdout.mock.calls.map(([chunk]) => String(chunk)).join("");
  return stripVTControlCharacters(output);
}

/** The numbered commands, in order. */
function numberedCommands(output: string) {
  return [...output.matchAll(/\d\. (.+?)\s*(?:\||│)/gu)].map((match) => match[1]);
}

describe("next steps", () => {
  it("bootstraps between install and dev, and starts a local database first", async () => {
    const output = await nextSteps(baseConfig, {
      bootstrap: "node scripts/bootstrap.ts",
      "db:start": "docker compose up -d",
    });
    expect(numberedCommands(output)).toEqual([
      "cd next-steps",
      "pnpm install",
      "pnpm run db:start",
      "pnpm run bootstrap",
      "pnpm run dev",
    ]);
    expect(output).toContain("Apply later changes  pnpm run db:push");
  });

  it("keeps the schema step in the database section without a bootstrap script", async () => {
    const output = await nextSteps(baseConfig, {});
    expect(numberedCommands(output)).toEqual(["cd next-steps", "pnpm install", "pnpm run dev"]);
    expect(output).toContain("Apply schema");
  });

  it("names the email provider the project sends with", async () => {
    const ses = await nextSteps({ ...baseConfig, emailDeploy: "ses" }, {});
    expect(ses).toContain("Set EMAIL_FROM and AWS_* to send auth emails");
    expect(ses).not.toContain("RESEND_API_KEY");
    mock.restore();
    expect(await nextSteps(baseConfig, {})).toContain("Set RESEND_API_KEY to send auth emails");
  });
});
