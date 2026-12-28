import { describe, expect, it } from "bun:test";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { execa } from "execa";

import { createVirtual } from "../src/index";
import { collectFiles, SMOKE_DIR } from "./setup";

type CreateOptions = Parameters<typeof createVirtual>[0];

/**
 * Parallel git worktrees run e2e at once: each sets E2E_PORT_OFFSET, and each app's Playwright
 * server then starts on its own port, pinned there, so no run tests another checkout's code.
 */
const baseConfig = {
  projectName: "e2e-ports",
  packageManager: "pnpm",
  install: false,
  git: false,
  payments: "none",
  auth: "none",
  api: "orpc",
  database: "none",
  orm: "none",
  dbSetup: "none",
  webDeploy: "none",
  serverDeploy: "none",
  frontend: ["tanstack-router"],
  backend: "hono",
  runtime: "node",
  addons: ["turborepo", "playwright"],
  extraApps: [{ kind: "frontend", name: "admin", frontend: "next" }],
} satisfies Partial<CreateOptions>;

async function generate(overrides: Partial<CreateOptions> = {}) {
  const result = await createVirtual({ ...baseConfig, ...overrides } as CreateOptions);
  if (result.isErr()) throw result.error;
  return collectFiles(result.value.root, result.value.root.path);
}

interface LoadedConfig {
  use?: { baseURL?: string };
  webServer?: WebServer | WebServer[];
  retries?: number;
}
interface WebServer {
  command: string;
  url: string;
  reuseExistingServer: boolean;
  env?: Record<string, string>;
}

/** The entry that serves the app; the API server's comes before it. */
function appServer({ webServer }: LoadedConfig): WebServer | undefined {
  return [webServer].flat().at(-1);
}

/** Loads an app's generated Playwright config the way Playwright does, under `env`. */
async function loadConfig(
  files: Map<string, string>,
  app: string,
  env: Record<string, string>,
): Promise<LoadedConfig> {
  const dir = join(SMOKE_DIR, "e2e-ports", app.replaceAll("/", "-"));
  await rm(dir, { recursive: true, force: true });
  const config = files.get(`${app}/playwright.config.ts`);
  if (config === undefined) throw new Error(`Missing ${app}/playwright.config.ts`);
  await mkdir(dirname(join(dir, "playwright.config.ts")), { recursive: true });
  await writeFile(join(dir, "playwright.config.ts"), config);
  await writeFile(
    join(dir, "print.ts"),
    'const { default: config } = await import("./playwright.config.ts");\nconsole.log(JSON.stringify(config));\n',
  );
  const inherited = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] =>
        !["CI", "E2E_PORT_OFFSET", "PLAYWRIGHT_BASE_URL"].includes(entry[0]) &&
        entry[1] !== undefined,
    ),
  );
  const { stdout } = await execa("bun", ["print.ts"], {
    cwd: dir,
    env: { ...inherited, ...env },
    extendEnv: false,
  });
  return JSON.parse(stdout.trim().split("\n").at(-1) ?? "{}") as LoadedConfig;
}

function portOf(url: string | undefined) {
  return url === undefined ? undefined : Number(new URL(url).port);
}

describe("e2e ports", () => {
  for (const [app, port, command] of [
    ["apps/web", 3001, /\bvite (?:dev|preview) --port (\d+) --strictPort$/],
    ["apps/admin", 3002, /\bnext (?:dev|start) --port (\d+)$/],
  ] as const) {
    it(`moves ${app}'s e2e server by E2E_PORT_OFFSET and pins it there`, async () => {
      const files = await generate();
      for (const offset of [0, 100]) {
        const config = await loadConfig(files, app, {
          E2E_PORT_OFFSET: String(offset),
          CI: "1",
        });
        const expected = port + offset;
        expect(portOf(config.use?.baseURL)).toBe(expected);
        expect(portOf(appServer(config)?.url)).toBe(expected);
        const pinned = command.exec(appServer(config)?.command ?? "");
        expect(pinned?.[1], appServer(config)?.command).toBe(String(expected));
        // CI never reuses a server it did not start: a taken port fails the run.
        expect(appServer(config)?.reuseExistingServer).toBe(false);
      }
      const local = await loadConfig(files, app, {});
      expect(portOf(local.use?.baseURL)).toBe(port);
      expect(appServer(local)?.command).toMatch(/ dev /);
      expect(appServer(local)?.reuseExistingServer).toBe(true);
    });
  }

  it("tests the build in CI, and never hides a flaky test behind a retry", async () => {
    const files = await generate();
    const config = await loadConfig(files, "apps/web", { CI: "1" });
    expect(appServer(config)?.command).toMatch(/^pnpm run build && .*\bvite preview /);
    expect(config.retries).toBe(0);
    const built = await loadConfig(files, "apps/web", { CI: "1", E2E_SKIP_BUILD: "1" });
    expect(appServer(built)?.command).toMatch(/^pnpm exec vite preview /);
  });

  it("moves the API server too, and points it and the app at each other", async () => {
    const files = await generate({
      auth: "better-auth",
      database: "postgres",
      orm: "drizzle",
      extraApps: [],
    });
    const config = await loadConfig(files, "apps/web", { CI: "1", E2E_PORT_OFFSET: "100" });
    const [api, web] = [config.webServer].flat();
    expect(api?.env).toMatchObject({
      PORT: "3100",
      BETTER_AUTH_URL: "http://localhost:3100",
      CORS_ORIGIN: "http://localhost:3101",
    });
    expect(web?.env?.VITE_SERVER_URL).toBe("http://localhost:3100");
    // Without this the server would ignore PORT and answer for another checkout.
    expect(files.get("apps/server/src/index.ts")).toContain("process.env.PORT");
  });

  it("starts an app whose dev script Alchemy took over on its own port", async () => {
    const files = await generate({
      extraApps: [],
      webDeploy: "cloudflare",
      serverDeploy: "cloudflare",
      runtime: "workers",
    });
    const web = JSON.parse(files.get("apps/web/package.json") ?? "{}") as {
      scripts?: Record<string, string>;
    };
    expect(web.scripts?.dev).toBeUndefined();
    const config = await loadConfig(files, "apps/web", { E2E_PORT_OFFSET: "7" });
    expect(appServer(config)?.command).toMatch(/\bvite dev --port 3008 --strictPort$/);
  });
});
