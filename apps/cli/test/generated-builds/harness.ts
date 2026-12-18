import { expect } from "bun:test";
import { createServer } from "node:net";
import path from "node:path";

import { execa } from "execa";
import fs from "fs-extra";
import { z } from "zod";

import type { PackageManager } from "./samples";

export const packageScriptsSchema = z.object({
  scripts: z.record(z.string(), z.string()).optional(),
});

const serverAddressSchema = z.object({ port: z.number().int().positive() });

function readPositiveIntEnv(name: string, fallback: number) {
  const raw = process.env[name];
  if (!raw) return fallback;

  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export const commandTimeoutMs = readPositiveIntEnv("BTS_BUILD_SAMPLE_COMMAND_TIMEOUT_MS", 600_000);
export const commandProgressIntervalMs = readPositiveIntEnv(
  "BTS_BUILD_SAMPLE_PROGRESS_INTERVAL_MS",
  30_000,
);
export const sampleTimeoutMs = readPositiveIntEnv("BTS_BUILD_SAMPLE_TIMEOUT_MS", 1_500_000);
export function formatOutput(output: string | undefined) {
  if (!output) return "";
  if (output.length <= 8_000) return output;

  const head = output.slice(0, 3_000);
  const tail = output.slice(-4_000);
  return `${head}\n\n... [${output.length - 7_000} chars omitted] ...\n\n${tail}`;
}

export const installTimeoutMs = readPositiveIntEnv("BTS_BUILD_SAMPLE_INSTALL_TIMEOUT_MS", 300_000);
const installAttempts = 3;

/**
 * Installs dependencies, retrying a stalled install. Bun on Windows can stop
 * resolving with every registry response received ("waiting for 1 tasks"); a
 * fresh run with the warm manifest cache completes, so each attempt is bounded.
 */
export async function runInstall(
  sampleName: string,
  projectDir: string,
  command: string,
  args: string[],
) {
  for (let attempt = 1; ; attempt++) {
    try {
      await runCommand(sampleName, projectDir, command, args, installTimeoutMs);
      return;
    } catch (error) {
      const timedOut = error instanceof Error && error.message.includes("Timed out");
      if (!timedOut || attempt === installAttempts) throw error;
      console.info(
        JSON.stringify({ event: "generated-build:install:retry", sample: sampleName, attempt }),
      );
    }
  }
}

export async function runCommand(
  sampleName: string,
  projectDir: string,
  command: string,
  args: string[],
  timeoutMs = commandTimeoutMs,
) {
  const commandLabel = [command, ...args].join(" ");
  const startedAt = Date.now();
  let progressInterval: ReturnType<typeof setInterval> | undefined;

  console.info(
    JSON.stringify({
      event: "generated-build:command:start",
      sample: sampleName,
      command: commandLabel,
    }),
  );

  try {
    progressInterval = setInterval(() => {
      console.info(
        JSON.stringify({
          event: "generated-build:command:progress",
          sample: sampleName,
          command: commandLabel,
          elapsedMs: Date.now() - startedAt,
        }),
      );
    }, commandProgressIntervalMs);

    const result = await execa(command, args, {
      cwd: projectDir,
      all: true,
      reject: false,
      timeout: timeoutMs,
      env: {
        ...process.env,
        CI: "1",
        BTS_TELEMETRY: "0",
        NEXT_TELEMETRY_DISABLED: "1",
        HUSKY: "0",
        NODE_ENV: args.some((arg) => arg === "build" || arg.startsWith("build:"))
          ? "production"
          : process.env.NODE_ENV,
      },
    });

    if (result.failed) {
      throw new Error(
        [
          `Command failed in ${projectDir}: ${commandLabel}`,
          result.timedOut ? `Timed out after ${timeoutMs}ms` : "",
          `Exit code: ${result.exitCode ?? "unknown"}`,
          formatOutput(result.all),
        ]
          .filter(Boolean)
          .join("\n\n"),
      );
    }

    console.info(
      JSON.stringify({
        event: "generated-build:command:done",
        sample: sampleName,
        command: commandLabel,
        elapsedMs: Date.now() - startedAt,
      }),
    );
  } finally {
    if (progressInterval) clearInterval(progressInterval);
  }
}

export function getPackageManagerCommand(
  packageManager: PackageManager,
  script: "install" | "build",
) {
  if (script === "install") {
    return { command: packageManager, args: ["install"] };
  }
  return { command: packageManager, args: ["run", script] };
}

export async function runWorkspaceTypeChecks(
  sampleName: string,
  projectDir: string,
  packageManager: PackageManager,
) {
  for (const workspaceRoot of ["apps", "packages"]) {
    const rootDir = path.join(projectDir, workspaceRoot);
    if (!(await fs.pathExists(rootDir))) continue;

    const entries = await fs.readdir(rootDir, { withFileTypes: true });
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isDirectory()) continue;

      const workspaceDir = path.join(rootDir, entry.name);
      const packageJsonPath = path.join(workspaceDir, "package.json");
      if (!(await fs.pathExists(packageJsonPath))) continue;

      const packageJson = packageScriptsSchema.parse(await fs.readJson(packageJsonPath));
      const typecheckScript = packageJson.scripts?.["check-types"];
      if (await fs.pathExists(path.join(workspaceDir, "tsconfig.json"))) {
        expect(
          typecheckScript,
          `${sampleName}: ${workspaceRoot}/${entry.name} needs a check-types script`,
        ).toBeDefined();
      }
      if (!typecheckScript) continue;

      await runCommand(
        `${sampleName}:${workspaceRoot}/${entry.name}`,
        workspaceDir,
        packageManager,
        ["run", "check-types"],
      );
    }
  }
}
export async function getAvailablePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = serverAddressSchema.safeParse(server.address());
      if (!address.success) {
        server.close();
        reject(new Error("Could not allocate a port for the generated runtime probe"));
        return;
      }

      server.close((error) => {
        if (error) reject(error);
        else resolve(address.data.port);
      });
    });
  });
}
export async function fetchWhenReady(url: string, init?: RequestInit) {
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      const response = await fetch(url, {
        ...init,
        signal: init?.signal ?? AbortSignal.timeout(5000),
      });
      // SSR can send headers before compilation/streaming finishes. Consume the
      // body inside the retry boundary so a timeout does not escape afterwards.
      const body = await response.arrayBuffer();
      return new Response(body, { status: response.status, headers: response.headers });
    } catch {
      init?.signal?.throwIfAborted();
      await Bun.sleep(100);
      init?.signal?.throwIfAborted();
    }
  }

  return undefined;
}

/**
 * Points a server `.env` at a test database. With row-level security (`DATABASE_OWNER_URL` in
 * the file) the owner URL is the given one and DATABASE_URL the app's own login on it, named
 * after the database so runs do not share it; `db:rls` creates it. Returns the new text and the
 * login, which `dropDatabaseLogin` removes after the database.
 */
export function pointEnvAtDatabase(envText: string, databaseUrl: URL) {
  if (!/^DATABASE_OWNER_URL=/m.test(envText)) {
    return {
      envText: envText.replace(/^DATABASE_URL=.*$/m, `DATABASE_URL=${databaseUrl.toString()}`),
      login: undefined,
    };
  }
  const loginUrl = new URL(databaseUrl);
  const login = `${databaseUrl.pathname.slice(1)}_server`;
  loginUrl.username = login;
  loginUrl.password = `Login-${crypto.randomUUID()}`;
  return {
    envText: envText
      .replace(/^DATABASE_OWNER_URL=.*$/m, `DATABASE_OWNER_URL=${databaseUrl.toString()}`)
      .replace(/^DATABASE_URL=.*$/m, `DATABASE_URL=${loginUrl.toString()}`),
    login: { name: login, url: loginUrl.toString() },
  };
}

/** Drops a login `pointEnvAtDatabase` named, once its database is gone. */
export async function dropDatabaseLogin(
  admin: { unsafe: (query: string) => Promise<unknown> },
  login: string | undefined,
) {
  if (login !== undefined) await admin.unsafe(`DROP ROLE IF EXISTS "${login}"`);
}
