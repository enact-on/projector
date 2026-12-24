import { describe, expect, it } from "bun:test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { execa } from "execa";

import { createVirtual } from "../src/index";
import { collectFiles, SMOKE_DIR } from "./setup";

type CreateOptions = Parameters<typeof createVirtual>[0];

const baseConfig = {
  projectName: "env-check-test",
  packageManager: "bun",
  install: false,
  git: false,
  payments: "none",
  auth: "better-auth",
  api: "orpc",
  database: "sqlite",
  orm: "drizzle",
  dbSetup: "none",
  webDeploy: "none",
  serverDeploy: "none",
  frontend: ["tanstack-router"],
  backend: "hono",
  runtime: "bun",
  addons: ["turborepo", "env-check"],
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

function scripts(files: Map<string, string>, path = "package.json") {
  return (JSON.parse(file(files, path)) as { scripts?: Record<string, string> }).scripts ?? {};
}

describe("env-check addon", () => {
  it("writes a Zod spec per app with typed variables", async () => {
    const files = await generate();
    const server = file(files, "apps/server/src/env.schema.ts");
    expect(server).toContain("BETTER_AUTH_SECRET: z.string().min(32");
    expect(server).toContain("BETTER_AUTH_URL: z.url()");
    expect(server).toContain("DATABASE_URL: z.string().min(1)");
    const web = file(files, "apps/web/src/env.schema.ts");
    expect(web).toContain("VITE_SERVER_URL: z.url()");
    expect(web).toContain('publicEnvKeys = ["VITE_SERVER_URL"]');
  });

  it("marks Better Auth plugin keys that switch features off as optional", async () => {
    const files = await generate({
      addons: ["turborepo", "env-check", "auth-social", "recaptcha"],
    });
    const server = file(files, "apps/server/src/env.schema.ts");
    expect(server).toContain("GOOGLE_CLIENT_ID: z.string().min(1).optional()");
    expect(server).toContain("GITHUB_CLIENT_SECRET: z.string().min(1).optional()");
    // reCAPTCHA ships with test keys, so its secret stays required.
    expect(server).toContain("RECAPTCHA_SECRET_KEY: z.string().min(1),");
  });

  it("needs deploy-only variables in production, not in a local .env", async () => {
    const files = await generate({
      runtime: "node",
      emailDeploy: "ses",
      addons: ["turborepo", "env-check", "auth-emails"],
    });
    expect(file(files, "apps/server/src/env.schema.ts")).toContain(
      "EMAIL_FROM: z.string().min(1).optional()",
    );

    // Run the generated module: development reads undefined, anything else throws.
    const directory = join(SMOKE_DIR, "deploy-only-env");
    await mkdir(directory, { recursive: true });
    const runtime = file(files, "apps/server/src/env.runtime.ts")
      .replace('import { config } from "dotenv";', "const config = (_options: unknown) => {};")
      .replace(
        'import { parseEnvValue } from "./env.schema";',
        "const parseEnvValue = (_key: string, value: string) => value;",
      );
    const module = join(directory, "env.runtime.ts");
    await writeFile(module, runtime);
    const read = (nodeEnv: string | undefined, value = "") =>
      execa(
        "bun",
        ["-e", `import { ENV } from ${JSON.stringify(module)}; console.log(ENV.EMAIL_FROM);`],
        {
          cwd: directory,
          reject: false,
          extendEnv: false,
          env: { PATH: process.env.PATH, NODE_ENV: nodeEnv, EMAIL_FROM: value },
        },
      );
    expect((await read("development")).stdout).toBe("undefined");
    expect((await read("production", "app@example.com")).stdout).toBe("app@example.com");
    for (const nodeEnv of ["production", undefined]) {
      expect((await read(nodeEnv)).stderr).toContain("Missing environment variable: EMAIL_FROM");
    }
  });

  it("validates server variables on first read", async () => {
    const files = await generate();
    const runtime = file(files, "apps/server/src/env.runtime.ts");
    expect(runtime).toContain('import { parseEnvValue } from "./env.schema"');
    expect(runtime).toContain("return parseEnvValue(key, value)");
    // The lazy getter shape is kept: `generate app` patches CORS_ORIGIN's getter.
    expect(runtime).toMatch(/get CORS_ORIGIN\(\)/);
  });

  it("adds env:check scripts and the checker", async () => {
    const files = await generate();
    expect(scripts(files)["env:check"]).toBe("bun scripts/check-env.ts");
    expect(scripts(files)["env:check:examples"]).toBe("bun scripts/check-env.ts --examples");
    expect(file(files, "scripts/check-env.ts")).toContain("src/env.schema.ts");
  });

  it("fails when turbo.json misses a declared variable or lists one nobody declares", async () => {
    const files = await generate({ addons: ["turborepo", "env-check", "auth-social"] });
    const dir = join(SMOKE_DIR, "env-check-turbo");
    for (const [path, content] of files) {
      await mkdir(dirname(join(dir, path)), { recursive: true });
      await writeFile(join(dir, path), content);
    }
    const check = () =>
      execa("bun", ["scripts/check-env.ts", "--examples"], { cwd: dir, reject: false });

    // A fresh project lists every declared variable.
    const fresh = await check();
    expect(fresh.stderr).toBe("");
    expect(fresh.exitCode).toBe(0);

    const turboPath = join(dir, "turbo.json");
    const turbo = JSON.parse(await readFile(turboPath, "utf8")) as { globalEnv: string[] };
    turbo.globalEnv = [...turbo.globalEnv.filter((key) => key !== "VITE_SERVER_URL"), "OLD_KEY"];
    await writeFile(turboPath, JSON.stringify(turbo));
    const drifted = await check();
    expect(drifted.exitCode).toBe(1);
    expect(drifted.stderr).toContain("Add VITE_SERVER_URL to globalEnv");
    expect(drifted.stderr).toContain("OLD_KEY is in globalEnv");
  });

  it("passes on a fresh project with extra apps, whose origins the server allows", async () => {
    const files = await generate({
      extraApps: [{ kind: "frontend", name: "admin", frontend: "next" }],
    });
    expect(file(files, "apps/server/.env.example")).toContain("ADDITIONAL_CORS_ORIGINS=");
    const dir = join(SMOKE_DIR, "env-check-extra-apps");
    for (const [path, content] of files) {
      await mkdir(dirname(join(dir, path)), { recursive: true });
      await writeFile(join(dir, path), content);
    }
    for (const args of [[], ["--examples"]]) {
      const result = await execa("bun", ["scripts/check-env.ts", ...args], {
        cwd: dir,
        reject: false,
      });
      expect(result.stderr).toBe("");
      expect(result.exitCode).toBe(0);
    }
  });

  it("runs the checker with node for npm and pnpm projects", async () => {
    const files = await generate({ packageManager: "pnpm" });
    expect(scripts(files)["env:check"]).toBe("node scripts/check-env.ts");
  });

  it("runs the example check from git hooks", async () => {
    const husky = await generate({ addons: ["turborepo", "env-check", "husky"] });
    expect(file(husky, ".husky/pre-commit")).toContain("bun run env:check:examples");
    const lefthook = await generate({ addons: ["turborepo", "env-check", "lefthook"] });
    expect(file(lefthook, "lefthook.yml")).toContain("run: bun run env:check:examples");
  });

  it("reuses varlock's schema validation when varlock is selected", async () => {
    const files = await generate({ addons: ["turborepo", "env-check", "varlock"] });
    expect(scripts(files)["env:check"]).toContain("varlock load --path ./apps/server/");
    expect(files.has("scripts/check-env.ts")).toBe(false);
    expect(files.has("apps/server/src/env.schema.ts")).toBe(false);
  });

  it("leaves projects without the addon unchanged", async () => {
    const files = await generate({ addons: ["turborepo"] });
    expect(files.has("apps/server/src/env.schema.ts")).toBe(false);
    expect(file(files, "apps/server/src/env.runtime.ts")).not.toContain("parseEnvValue");
    expect(scripts(files)["env:check"]).toBeUndefined();
  });
});
