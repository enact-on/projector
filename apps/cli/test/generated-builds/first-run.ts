import { expect } from "bun:test";
import { createWriteStream } from "node:fs";
import path from "node:path";

import { execa } from "execa";
import fs from "fs-extra";

import { commandTimeoutMs, fetchWhenReady, getAvailablePort, runCommand } from "./harness";
import type { SelectedBuildSample } from "./samples";

/**
 * Signs up in the generated web app the way a developer does on the first run: no email
 * provider, so the verification link comes from the server's console. Every failed request and
 * console error counts, because a blocked cross-origin call shows up nowhere else.
 */
const SIGN_UP_PROBE = `import { existsSync, readFileSync } from "node:fs";

import { chromium } from "@playwright/test";

const { WEB_ORIGIN, SERVER_LOG } = process.env;
const executablePath = process.env.BTS_CHROMIUM_PATH || undefined;
if (!existsSync(executablePath ?? chromium.executablePath())) {
  console.log("no-browser");
  process.exit(0);
}

const problems = [];
const browser = await chromium.launch({ executablePath });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(60_000);
  page.on("requestfailed", (request) => {
    // Navigating away cancels requests in flight.
    const reason = request.failure()?.errorText ?? "";
    if (reason !== "net::ERR_ABORTED") problems.push(\`\${request.url()}: \${reason}\`);
  });
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });

  await page.goto(\`\${WEB_ORIGIN}/login\`, { waitUntil: "networkidle" });
  await page.locator("input[name=name]").fill("First Run");
  await page.locator("input[name=email]").fill("first-run@example.com");
  await page.locator("input[name=password]").fill("First-run-password-1");
  await page.locator("form button[type=submit]").click();
  await page.waitForURL("**/verify-email**");

  let link;
  for (let attempt = 0; attempt < 100 && !link; attempt++) {
    link = /https?:\\/\\/\\S+\\/verify-email\\?\\S+/u.exec(readFileSync(SERVER_LOG, "utf8"))?.[0];
    if (!link) await page.waitForTimeout(100);
  }
  if (!link) throw new Error("The server console has no verification link.");
  await page.goto(link);

  await page.goto(\`\${WEB_ORIGIN}/dashboard\`);
  await page.getByText("Welcome First Run").waitFor();
  if (problems.length > 0) throw new Error(\`The browser reported problems:\\n\${problems.join("\\n")}\`);
  console.log("signed-up");
} catch (error) {
  console.error(problems.join("\\n"));
  throw error;
} finally {
  await browser.close();
}
`;

/**
 * What a developer sees first: the project passes its own formatter, and signing up in a real
 * browser works against the separate API server without any account or key.
 * Run after `verify-fresh`, which leaves each `.env` and the local database in place.
 * Without a browser the sign-up is skipped, unless BTS_REQUIRE_BROWSER=1, which installs one.
 */
export async function validateFirstRun(sample: SelectedBuildSample, projectDir: string) {
  if (!sample.checks.includes("first-run")) return;
  const webDir = path.join(projectDir, "apps/web");

  await runCommand(sample.name, projectDir, "pnpm", ["exec", "prettier", "--check", "."]);

  if (process.env.BTS_REQUIRE_BROWSER === "1" && !process.env.BTS_CHROMIUM_PATH) {
    await runCommand(sample.name, webDir, "pnpm", [
      "exec",
      "playwright",
      "install",
      "--with-deps",
      "chromium",
    ]);
  }

  const webPort = await getAvailablePort();
  // The generated Node server always listens here.
  const serverOrigin = "http://localhost:3000";
  const webOrigin = `http://localhost:${webPort}`;
  const serverLog = path.join(projectDir, "first-run-server.log");
  const webLog = path.join(projectDir, "first-run-web.log");
  const probe = path.join(webDir, "first-run-probe.mjs");
  await fs.writeFile(probe, SIGN_UP_PROBE);

  // Each app names its own environment, as `pnpm run dev` leaves it to.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => entry[0] !== "NODE_ENV" && entry[1] !== undefined,
    ),
  );
  const start = (cwd: string, args: string[], logFile: string, extra: Record<string, string>) => {
    const child = execa("pnpm", args, {
      cwd,
      all: true,
      buffer: false,
      reject: false,
      timeout: commandTimeoutMs,
      killDescendants: true,
      extendEnv: false,
      env: { ...env, NEXT_TELEMETRY_DISABLED: "1", ...extra },
    });
    child.all.pipe(createWriteStream(logFile));
    return child;
  };

  const apps = [
    start(path.join(projectDir, "apps/server"), ["run", "dev"], serverLog, {
      BETTER_AUTH_URL: serverOrigin,
      CORS_ORIGIN: webOrigin,
    }),
    start(webDir, ["exec", "next", "dev", "--port", String(webPort)], webLog, {
      NEXT_PUBLIC_SERVER_URL: serverOrigin,
    }),
  ];
  try {
    expect((await fetchWhenReady(`${serverOrigin}/api/auth/ok`))?.status).toBe(200);
    // The first request compiles the page.
    const login = await fetchWhenReady(`${webOrigin}/login`, {
      signal: AbortSignal.timeout(120_000),
    });
    expect(login?.status).toBe(200);

    const result = await execa("node", [probe], {
      cwd: webDir,
      all: true,
      reject: false,
      timeout: commandTimeoutMs,
      env: { WEB_ORIGIN: webOrigin, SERVER_LOG: serverLog },
    });
    if (result.stdout.includes("no-browser")) {
      if (process.env.BTS_REQUIRE_BROWSER === "1") throw new Error("Playwright has no browser");
      console.warn(`[${sample.name}] browser sign-up skipped: no Chromium for Playwright`);
      return;
    }
    expect(result.exitCode, result.all).toBe(0);
    expect(result.stdout).toContain("signed-up");
  } catch (error) {
    const logs = await Promise.all([serverLog, webLog].map((file) => fs.readFile(file, "utf8")));
    throw new Error(`First run failed:\n${logs.join("\n---\n")}`, { cause: error });
  } finally {
    for (const app of apps) app.kill("SIGTERM");
    await Promise.all(apps);
    await fs.remove(probe);
  }
}
