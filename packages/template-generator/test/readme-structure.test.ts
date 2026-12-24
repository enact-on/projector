import { expect, test } from "bun:test";

import type { ProjectConfig } from "@better-t-stack/types";

import { VirtualFileSystem } from "../src/core/virtual-fs";
import { processReadme } from "../src/processors/readme-generator";

const config: ProjectConfig = {
  projectName: "demo",
  projectDir: "/tmp/demo",
  relativePath: "demo",
  database: "postgres",
  orm: "drizzle",
  backend: "hono",
  runtime: "node",
  frontend: ["next"],
  addons: ["turborepo"],
  auth: "better-auth",
  payments: "none",
  emailRenderer: "none",
  emailDeploy: "ses",
  i18n: "none",
  git: true,
  packageManager: "pnpm",
  install: false,
  dbSetup: "none",
  api: "orpc",
  webDeploy: "none",
  serverDeploy: "none",
  extraApps: [{ kind: "frontend", name: "admin", frontend: "next" }],
};

test("the README lists every workspace, extra apps included", () => {
  const vfs = new VirtualFileSystem();
  vfs.writeJson("package.json", { name: "demo" });
  const workspaces = ["apps/server", "apps/web", "packages/db", "packages/email", "packages/infra"];
  for (const workspace of workspaces) vfs.writeJson(`${workspace}/package.json`, {});
  processReadme(vfs, config);

  const readme = vfs.readFile("README.md") ?? "";
  const structure = /## Project Structure\s+```\n(.*?)```/su.exec(readme)?.[1] ?? "";
  expect(structure).toBe(`demo/
├── apps/
│   ├── admin/       # Frontend application (Next.js)
│   ├── server/      # Backend API (Hono, ORPC)
│   └── web/         # Frontend application (Next.js)
├── packages/
│   ├── db/          # Database schema & queries
│   ├── email/       # Email templates and sending
│   └── infra/       # Cloud resources and deployment (Alchemy)
`);
});
