import { describe, expect, test } from "bun:test";

import type { ProjectConfig } from "@better-t-stack/types";

import { loadTemplates } from "../src/core/template-reader";
import { VirtualFileSystem } from "../src/core/virtual-fs";
import { runProjectPipeline } from "../src/generator";

/**
 * Deploy, addon and tooling output that the template audit found broken:
 * package-manager-specific hook commands, provider addon gating, turbo build
 * outputs, unprivileged Docker images and the Vitest server setup for Nitro.
 */

function baseConfig(overrides: Partial<ProjectConfig> = {}): ProjectConfig {
  return {
    projectName: "audit",
    projectDir: "/tmp/audit",
    relativePath: "audit",
    database: "none",
    orm: "none",
    backend: "hono",
    runtime: "bun",
    frontend: ["tanstack-router"],
    addons: ["turborepo"],
    auth: "none",
    payments: "none",
    emailRenderer: "none",
    emailDeploy: "none",
    i18n: "none",
    git: false,
    packageManager: "bun",
    install: false,
    dbSetup: "none",
    api: "orpc",
    webDeploy: "none",
    serverDeploy: "none",
    ...overrides,
  };
}

const templates = await loadTemplates();

async function generateVfs(overrides: Partial<ProjectConfig>): Promise<VirtualFileSystem> {
  const vfs = new VirtualFileSystem();
  await runProjectPipeline(vfs, templates, baseConfig(overrides));
  return vfs;
}

describe("lefthook commands", () => {
  const cases = [
    ["npm", "npx --no -- biome check"],
    ["pnpm", "pnpm exec biome check"],
    ["bun", "bun x biome check"],
  ] as const;

  for (const [packageManager, command] of cases) {
    test(`runs local binaries through ${packageManager}`, async () => {
      const vfs = await generateVfs({
        packageManager,
        addons: ["turborepo", "lefthook", "biome"],
      });
      const config = vfs.readFile("lefthook.yml") ?? "";

      expect(config).toContain(command);
      expect(config).not.toMatch(/run: (npm|pnpm|bun) biome/);
    });
  }

  test("scopes oxlint and oxfmt to the files they understand", async () => {
    const vfs = await generateVfs({
      packageManager: "npm",
      addons: ["turborepo", "lefthook", "oxlint"],
    });
    const config = vfs.readFile("lefthook.yml") ?? "";

    expect(config).toContain("npx --no -- oxlint --fix");
    expect(config).toContain("npx --no -- oxfmt --write");
    expect(config.match(/glob:/g)?.length).toBe(2);
  });
});

describe("provider addon modules", () => {
  test("are not emitted when their deploy target is not selected", async () => {
    const vfs = await generateVfs({ addons: ["turborepo", "aws-s3", "cloudflare-r2"] });

    expect(vfs.exists("apps/server/src/aws/s3.ts")).toBe(false);
    expect(vfs.exists("apps/server/src/cloudflare/r2.ts")).toBe(false);
  });

  test("land in the server Worker on a Cloudflare server deploy", async () => {
    const vfs = await generateVfs({
      runtime: "workers",
      serverDeploy: "cloudflare",
      addons: ["turborepo", "cloudflare-r2"],
    });

    expect(vfs.exists("apps/server/src/cloudflare/r2.ts")).toBe(true);
  });

  test("land in the web Worker when a self backend deploys to Cloudflare", async () => {
    const vfs = await generateVfs({
      frontend: ["next"],
      backend: "self",
      runtime: "none",
      api: "orpc",
      webDeploy: "cloudflare",
      addons: ["turborepo", "cloudflare-kv"],
    });

    expect(vfs.readFile("apps/web/src/cloudflare/kv.ts")).toContain('from "../env.server"');
    expect(vfs.exists("apps/server/src/cloudflare/kv.ts")).toBe(false);
  });
});

describe("turbo build outputs", () => {
  test("cache React Router's build directory", async () => {
    const vfs = await generateVfs({ frontend: ["react-router"] });
    const turbo = vfs.readJson<{ tasks: { build: { outputs: string[] } } }>("turbo.json");

    expect(turbo?.tasks.build.outputs).toContain("build/**");
  });

  test("cache TanStack Start's Nitro output", async () => {
    const vfs = await generateVfs({ frontend: ["tanstack-start"] });
    const turbo = vfs.readJson<{ tasks: { build: { outputs: string[] } } }>("turbo.json");

    expect(turbo?.tasks.build.outputs).toContain(".output/**");
  });
});

describe("server Docker images", () => {
  test("run the Nitro server as an unprivileged user", async () => {
    const vfs = await generateVfs({
      backend: "nitro",
      runtime: "node",
      packageManager: "pnpm",
      serverDeploy: "docker",
    });
    const dockerfile = vfs.readFile("apps/server/Dockerfile") ?? "";

    expect(dockerfile).toContain("USER node");
    expect(dockerfile.indexOf("USER node")).toBeLessThan(dockerfile.indexOf("CMD"));
  });

  test("build the AWS server image from a pruned, frozen install and drop root", async () => {
    const vfs = await generateVfs({
      runtime: "node",
      packageManager: "pnpm",
      serverDeploy: "aws",
    });
    const dockerfile = vfs.readFile("apps/server/Dockerfile") ?? "";

    expect(dockerfile).toContain("turbo@2 prune server --docker");
    expect(dockerfile).toContain("pnpm install --frozen-lockfile");
    expect(dockerfile).toContain("--prod --frozen-lockfile");
    expect(dockerfile).toContain("USER node");
    expect(dockerfile).not.toContain("COPY --from=builder /app /app");
  });
});

describe("Vitest addon", () => {
  test("covers a Nitro server's sources", async () => {
    const vfs = await generateVfs({
      backend: "nitro",
      runtime: "node",
      addons: ["turborepo", "vitest"],
    });
    const config = vfs.readFile("apps/server/vitest.config.ts") ?? "";

    expect(config).toContain('TEST_FILES = "server/**/*.test.ts"');
  });
});

describe("lint ignores", () => {
  test("skip framework build output and test reports", async () => {
    const biome = (await generateVfs({ addons: ["turborepo", "biome"] })).readFile("biome.json");
    const eslint = (await generateVfs({ addons: ["turborepo", "eslint"] })).readFile(
      "eslint.config.js",
    );

    for (const dir of [
      ".output",
      ".react-router",
      "build",
      ".astro",
      "coverage",
      "playwright-report",
    ]) {
      expect(biome).toContain(`"!**/${dir}"`);
      expect(eslint).toContain(`"**/${dir}/**"`);
    }
  });
});
