import { describe, expect, it } from "bun:test";

import { createVirtual } from "../src/index";
import { collectFiles } from "./setup";

type Frontend =
  | "tanstack-router"
  | "react-router"
  | "tanstack-start"
  | "next"
  | "svelte"
  | "solid"
  | "nuxt"
  | "astro";
type WebDeploy = "vercel" | "docker";
type GetServerUrl = (url: string | undefined) => string;

const MODULE_PATHS = {
  "tanstack-router": "apps/web/src/lib/server-url.ts",
  "react-router": "apps/web/src/lib/server-url.ts",
  "tanstack-start": "apps/web/src/lib/server-url.ts",
  next: "apps/web/src/lib/server-url.ts",
  svelte: "apps/web/src/lib/server-url.ts",
  solid: "apps/web/src/lib/server-url.ts",
  nuxt: "apps/web/app/lib/server-url.ts",
  astro: "apps/web/src/lib/server-url.ts",
} satisfies Record<Frontend, string>;

async function generate(frontend: Frontend, deploy: WebDeploy, api: "orpc" | "trpc" = "orpc") {
  const result = await createVirtual({
    projectName: "server-url",
    frontend: [frontend],
    backend: "hono",
    runtime: "node",
    api,
    auth: "better-auth",
    database: "sqlite",
    orm: "drizzle",
    dbSetup: "none",
    webDeploy: deploy,
    serverDeploy: deploy,
    install: false,
    git: false,
    packageManager: "pnpm",
  });
  if (result.isErr()) throw result.error;
  return collectFiles(result.value.root, result.value.root.path);
}

/** Evaluates the generated module with `window` and `process` under the test's control. */
function load(
  source: string,
  window?: { location: { origin: string } },
  env?: Record<string, string>,
) {
  const executable = new Bun.Transpiler({ loader: "ts" })
    .transformSync(source)
    .replaceAll("export function", "function");
  const evaluate = new Function("window", "process", `${executable}\nreturn getServerUrl;`);
  return evaluate(window, env ? { env } : undefined) as GetServerUrl;
}

const browser = { location: { origin: "https://app.example.com" } };

describe("getServerUrl module", () => {
  it.each(Object.keys(MODULE_PATHS) as Frontend[])(
    "is written once and imported by every caller (%s)",
    async (frontend) => {
      const files = await generate(frontend, "vercel");
      expect(files.get(MODULE_PATHS[frontend])).toContain("export function getServerUrl(");

      const callers = [...files].filter(
        ([file, content]) => file !== MODULE_PATHS[frontend] && content.includes("getServerUrl("),
      );
      expect(callers.length).toBeGreaterThan(0);
      for (const [file, content] of callers) {
        expect({ file, inline: content.includes("function getServerUrl(") }).toEqual({
          file,
          inline: false,
        });
        expect(content).toContain("import { getServerUrl } from");
      }
    },
  );

  it("is written for the tRPC client too", async () => {
    const files = await generate("tanstack-router", "docker", "trpc");
    expect(files.get("apps/web/src/utils/trpc.ts")).toContain(
      'import { getServerUrl } from "@/lib/server-url";',
    );
    expect(files.has("apps/web/src/lib/server-url.ts")).toBe(true);
  });

  it("is not written when the web app and server deploy separately", async () => {
    const result = await createVirtual({
      projectName: "server-url",
      frontend: ["tanstack-router"],
      backend: "hono",
      runtime: "node",
      api: "orpc",
      auth: "better-auth",
      database: "sqlite",
      orm: "drizzle",
      dbSetup: "none",
      webDeploy: "vercel",
      serverDeploy: "none",
      install: false,
      git: false,
      packageManager: "pnpm",
    });
    if (result.isErr()) throw result.error;
    const files = collectFiles(result.value.root, result.value.root.path);
    expect(files.has("apps/web/src/lib/server-url.ts")).toBe(false);
  });

  it("requires a URL on Docker and trims the trailing slash", async () => {
    const source = (await generate("next", "docker")).get(MODULE_PATHS.next) ?? "";
    expect(() => load(source, browser)(undefined)).toThrow(/server URL is not set/);
    expect(load(source, browser)("https://api.example.com/")).toBe("https://api.example.com");
    expect(load(source, undefined, { SERVER_URL: "http://server:3000/" })("/ignored")).toBe(
      "http://server:3000",
    );
  });

  it("falls back to the same-origin /api prefix on Vercel", async () => {
    const source = (await generate("next", "vercel")).get(MODULE_PATHS.next) ?? "";
    expect(load(source, browser)(undefined)).toBe("https://app.example.com/api");
    expect(load(source, browser)("https://api.example.com/")).toBe("https://api.example.com");
    expect(load(source, undefined, { SERVER_URL: "https://app.example.com/" })(undefined)).toBe(
      "https://app.example.com/api",
    );
    expect(load(source, undefined, { VERCEL_URL: "preview.example.com" })(undefined)).toBe(
      "https://preview.example.com/api",
    );
    expect(load(source, undefined, {})(undefined)).toBe("http://localhost:3000/api");
  });
});
