import { describe, expect, it } from "bun:test";

import { createVirtual } from "../src/index";
import { collectFiles } from "./setup";

type CreateOptions = Parameters<typeof createVirtual>[0];

async function generateApi(auth: CreateOptions["auth"]) {
  const result = await createVirtual({
    projectName: "trpc-errors",
    packageManager: "bun",
    install: false,
    git: false,
    payments: "none",
    examples: ["none"],
    addons: ["none"],
    frontend: ["tanstack-router"],
    backend: "hono",
    runtime: "bun",
    api: "trpc",
    auth,
    database: "sqlite",
    orm: "drizzle",
    dbSetup: "none",
    webDeploy: "none",
    serverDeploy: "none",
  } as CreateOptions);
  if (result.isErr()) throw result.error;
  const files = collectFiles(result.value.root, result.value.root.path);
  const api = files.get("packages/api/src/index.ts");
  if (api === undefined) throw new Error("Missing packages/api/src/index.ts");
  return api;
}

describe("tRPC error handling", () => {
  for (const auth of ["none", "better-auth", "clerk"] as const) {
    it(`keeps stacks and internal messages out of responses (auth: ${auth})`, async () => {
      const api = await generateApi(auth);
      expect(api).toContain("errorFormatter");
      expect(api).toContain("const { stack: _stack, ...data } = shape.data");
      // Unexpected errors are logged on the server by every procedure.
      expect(api).toContain("export const publicProcedure = t.procedure.use(logUnexpectedErrors)");
      if (auth !== "none") {
        expect(api).toContain("export const protectedProcedure = publicProcedure.use(");
      }
    });
  }
});
