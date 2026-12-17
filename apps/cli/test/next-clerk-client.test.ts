import { describe, expect, it } from "bun:test";

import { createVirtual } from "../src/index";
import { collectFiles } from "./setup";

type CreateOptions = Parameters<typeof createVirtual>[0];

const baseConfig = {
  projectName: "next-clerk-client",
  packageManager: "bun",
  install: false,
  git: false,
  payments: "none",
  addons: [],
  auth: "clerk",
  frontend: ["next"],
  database: "sqlite",
  orm: "drizzle",
} satisfies Partial<CreateOptions>;

async function generate(overrides: Partial<CreateOptions>) {
  const result = await createVirtual({ ...baseConfig, ...overrides } as CreateOptions);
  if (result.isErr()) throw result.error;
  return collectFiles(result.value.root, result.value.root.path);
}

const CASES = [
  { api: "orpc", backend: "self", runtime: "none", file: "apps/web/src/utils/orpc.ts" },
  { api: "orpc", backend: "hono", runtime: "bun", file: "apps/web/src/utils/orpc.ts" },
  { api: "trpc", backend: "self", runtime: "none", file: "apps/web/src/utils/trpc.ts" },
  { api: "trpc", backend: "hono", runtime: "bun", file: "apps/web/src/utils/trpc.ts" },
] as const;

describe("Next.js Clerk API client", () => {
  for (const { api, backend, runtime, file } of CASES) {
    it(`keeps @clerk/nextjs/server out of the browser bundle (${api}, ${backend})`, async () => {
      const files = await generate({ api, backend, runtime });
      const client = files.get(file) ?? "";
      const serverImport = client.indexOf('import("@clerk/nextjs/server")');

      expect(serverImport).toBeGreaterThan(-1);
      // Next.js replaces process.env.NEXT_RUNTIME at build time and leaves it empty in
      // browser bundles, so the bundler drops the import. A runtime check such as
      // environmentManager.isServer() keeps it, and the build fails on server-only.
      const guard = client.lastIndexOf("if (process.env.NEXT_RUNTIME) {", serverImport);
      expect(guard).toBeGreaterThan(-1);
      expect(client.slice(guard, serverImport)).not.toMatch(/^\s*\}/mu);
      expect(client).not.toContain("typeof window");
    });
  }
});
