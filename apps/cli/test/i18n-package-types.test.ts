import { describe, expect, it } from "bun:test";

import { createVirtual } from "../src/index";
import { collectFiles } from "./setup";

type CreateOptions = Parameters<typeof createVirtual>[0];

const baseConfig = {
  projectName: "i18n-types",
  install: false,
  git: false,
  frontend: ["tanstack-router"],
  backend: "hono",
  database: "none",
  orm: "none",
  api: "trpc",
  auth: "none",
  payments: "none",
  dbSetup: "none",
  webDeploy: "none",
  serverDeploy: "none",
  addons: ["turborepo"],
  i18n: "i18next",
  i18nOptions: { sourceLocale: "en", locales: ["en", "fr"], translateSkill: false },
} satisfies Partial<CreateOptions>;

async function i18nPackage(overrides: Partial<CreateOptions>) {
  const result = await createVirtual({ ...baseConfig, ...overrides } as CreateOptions);
  if (result.isErr()) throw result.error;
  const files = collectFiles(result.value.root, result.value.root.path);
  return {
    tsconfig: JSON.parse(files.get("packages/i18n/tsconfig.json") ?? "{}"),
    pkg: JSON.parse(files.get("packages/i18n/package.json") ?? "{}"),
    test: files.get("packages/i18n/test/format.test.ts") ?? "",
  };
}

describe("packages/i18n test types", () => {
  it("adds Bun's types when Bun runs the tests on another runtime", async () => {
    const { tsconfig, pkg, test } = await i18nPackage({ packageManager: "bun", runtime: "node" });
    expect(test).toContain('from "bun:test"');
    expect(tsconfig.include).toContain("test/**/*");
    expect(tsconfig.compilerOptions.types).toEqual(["node", "bun"]);
    expect(pkg.devDependencies).toHaveProperty("@types/bun");
  });

  it("keeps the base types when the runtime is Bun", async () => {
    const { tsconfig } = await i18nPackage({ packageManager: "bun", runtime: "bun" });
    expect(tsconfig.compilerOptions.types).toBeUndefined();
  });

  it("leaves Bun out when Vitest runs the tests", async () => {
    const { tsconfig, pkg, test } = await i18nPackage({ packageManager: "pnpm", runtime: "node" });
    expect(test).toContain('from "vitest"');
    expect(tsconfig.compilerOptions.types).toBeUndefined();
    expect(pkg.devDependencies).not.toHaveProperty("@types/bun");
  });
});
