import { describe, expect, it } from "bun:test";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parseEnv } from "node:util";

import { execa } from "execa";

import { createVirtual } from "../src/index";
import { collectFiles, SMOKE_DIR } from "./setup";

type CreateOptions = Parameters<typeof createVirtual>[0];

/**
 * A deployment that forgets NODE_ENV must behave as production: development-only behaviour
 * (emails printed instead of sent, no auth rate limits, Expo origins) needs NODE_ENV to name a
 * local environment. Local development names it in the server's git-ignored .env.
 */
const baseConfig = {
  projectName: "production-default",
  packageManager: "pnpm",
  install: false,
  git: false,
  payments: "none",
  auth: "better-auth",
  api: "orpc",
  database: "postgres",
  orm: "drizzle",
  dbSetup: "none",
  webDeploy: "none",
  serverDeploy: "none",
  frontend: ["next"],
  backend: "hono",
  runtime: "node",
  addons: ["turborepo", "env-check", "auth-emails"],
} satisfies Partial<CreateOptions>;

async function generate(overrides: Partial<CreateOptions> = {}) {
  const result = await createVirtual({ ...baseConfig, ...overrides } as CreateOptions);
  if (result.isErr()) throw result.error;
  return collectFiles(result.value.root, result.value.root.path);
}

function file(files: Map<string, string>, path: string) {
  const content = files.get(path);
  if (content === undefined) throw new Error(`Missing ${path}`);
  return content;
}

async function writeProject(files: Map<string, string>, name: string) {
  const dir = join(SMOKE_DIR, name);
  await rm(dir, { recursive: true, force: true });
  for (const [path, content] of files) {
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path), content);
  }
  return dir;
}

/** Runs a script with Bun under exactly this NODE_ENV (`undefined`: not set at all). */
async function runWith(dir: string, script: string, nodeEnv: string | undefined) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => entry[0] !== "NODE_ENV" && entry[1] !== undefined,
    ),
  );
  if (nodeEnv !== undefined) env.NODE_ENV = nodeEnv;
  const result = await execa("bun", [script], { cwd: dir, env, extendEnv: false });
  return result.stdout;
}

describe("production is the default when NODE_ENV is unset", () => {
  it("prints auth emails only where NODE_ENV names a local environment", async () => {
    const files = await generate();
    const dir = await writeProject(files, "production-default-email");
    await writeFile(
      join(dir, "probe.ts"),
      `import { sendAuthEmail } from "./packages/auth/src/lib/email.ts";
try {
  await sendAuthEmail({}, { kind: "magic-link", to: "user@example.test", url: "https://app.test/x" });
  console.log("RESULT=printed");
} catch {
  console.log("RESULT=refused");
}
`,
    );
    for (const [nodeEnv, outcome] of [
      [undefined, "refused"],
      ["production", "refused"],
      ["staging", "refused"],
      ["development", "printed"],
      ["test", "printed"],
    ] as const) {
      expect(await runWith(dir, "probe.ts", nodeEnv), `NODE_ENV=${nodeEnv}`).toContain(
        `RESULT=${outcome}`,
      );
    }
  });

  it("keeps Better Auth's rate limits on unless NODE_ENV names a local environment", async () => {
    const files = await generate({ frontend: ["tanstack-router", "native-bare"] });
    const auth = file(files, "packages/auth/src/index.ts");
    // Better Auth turns rate limits on only for NODE_ENV=production, and reads NODE_ENV once
    // when it loads; the config decides for itself when createAuth runs.
    expect(auth).toMatch(/rateLimit: \{\s*enabled: /);
    expect(auth).not.toContain("isProduction");
  });

  it("names the local environment in the server's .env, which bootstrap fills", async () => {
    const files = await generate();
    expect(parseEnv(file(files, "apps/server/.env")).NODE_ENV).toBe("development");
    expect(parseEnv(file(files, "apps/server/.env.example")).NODE_ENV).toBe("");
    expect(file(files, "scripts/bootstrap.ts")).toContain('NODE_ENV: "development"');

    const dir = await writeProject(files, "production-default-env-check");
    for (const args of [[], ["--examples"]]) {
      const result = await execa("bun", ["scripts/check-env.ts", ...args], {
        cwd: dir,
        reject: false,
      });
      expect(result.stderr).toBe("");
      expect(result.exitCode).toBe(0);
    }
  });

  it("keeps a Docker Compose deployment in production despite the local .env", async () => {
    const files = await generate({ serverDeploy: "docker", webDeploy: "docker" });
    const compose = file(files, "docker-compose.yml");
    const server = compose.slice(compose.indexOf("\n  server:"));
    expect(server).toContain("path: apps/server/.env");
    expect(server).toMatch(/environment:\n(?:\s+#.*\n)?\s+NODE_ENV: production/);
  });

  it("leaves NODE_ENV to frameworks and Workers that set or bind it themselves", async () => {
    const selfHosted = await generate({ backend: "self", runtime: "none" });
    expect(parseEnv(file(selfHosted, "apps/web/.env")).NODE_ENV).toBeUndefined();
    const workers = await generate({
      frontend: ["tanstack-router"],
      runtime: "workers",
      serverDeploy: "cloudflare",
      webDeploy: "cloudflare",
      dbSetup: "neon",
    });
    for (const path of ["apps/server/.env", "apps/server/.env.example"]) {
      if (workers.has(path)) expect(parseEnv(file(workers, path)).NODE_ENV).toBeUndefined();
    }
  });

  it("reads an unset NODE_ENV as production in Next.js apps", async () => {
    const files = await generate();
    const dir = await writeProject(files, "production-default-next");
    await writeFile(
      join(dir, "probe.ts"),
      `process.env.NEXT_PUBLIC_SERVER_URL = "http://localhost:3000";
const { ENV } = await import("./apps/web/src/env.ts");
console.log(\`RESULT=\${ENV.NODE_ENV}\`);
`,
    );
    expect(await runWith(dir, "probe.ts", undefined)).toContain("RESULT=production");
    expect(await runWith(dir, "probe.ts", "development")).toContain("RESULT=development");
  });
});
