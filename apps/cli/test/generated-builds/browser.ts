import { expect } from "bun:test";
import { createWriteStream } from "node:fs";
import path from "node:path";

import { execa } from "execa";
import fs from "fs-extra";

import { commandTimeoutMs, fetchWhenReady, getAvailablePort, runCommand } from "./harness";
import type { SelectedBuildSample } from "./samples";

/**
 * The start of a browser probe: opens a page and collects failed requests and console errors,
 * because a blocked cross-origin call shows up nowhere else. End it with BROWSER_PROBE_END.
 */
export const BROWSER_PROBE_START = `import { existsSync, readFileSync } from "node:fs";

import { chromium } from "@playwright/test";

const { WEB_ORIGIN, SERVER_LOG } = process.env;
const executablePath = process.env.BTS_CHROMIUM_PATH || undefined;
if (!existsSync(executablePath ?? chromium.executablePath())) {
  console.log("no-browser");
  process.exit(0);
}

const problems = [];
const browser = await chromium.launch({ executablePath });
const openPage = async () => {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(60_000);
  page.on("requestfailed", (request) => {
    // Navigating away cancels requests in flight.
    const reason = request.failure()?.errorText ?? "";
    if (reason !== "net::ERR_ABORTED") problems.push(\`\${request.url()}: \${reason}\`);
  });
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  return page;
};
try {
`;

export const BROWSER_PROBE_END = `
  if (problems.length > 0) throw new Error(\`The browser reported problems:\\n\${problems.join("\\n")}\`);
  console.log("passed");
} catch (error) {
  console.error(problems.join("\\n"));
  throw error;
} finally {
  await browser.close();
}
`;

/**
 * Starts the generated Next.js app and its separate API server in development, and runs a
 * browser probe against them. Uses each app's `.env`; the project needs pnpm and Playwright.
 * Without a browser the probe is skipped, unless BTS_REQUIRE_BROWSER=1, which installs one.
 */
export async function probeInBrowser(
  sample: SelectedBuildSample,
  projectDir: string,
  probeSource: string,
) {
  const webDir = path.join(projectDir, "apps/web");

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
  const serverLog = path.join(projectDir, "probe-server.log");
  const webLog = path.join(projectDir, "probe-web.log");
  const probe = path.join(webDir, "browser-probe.mjs");
  await fs.writeFile(probe, probeSource);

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
    const page = await fetchWhenReady(`${webOrigin}/login`, {
      signal: AbortSignal.timeout(120_000),
    });
    expect(page?.status).toBe(200);

    const result = await execa("node", [probe], {
      cwd: webDir,
      all: true,
      reject: false,
      timeout: commandTimeoutMs,
      env: { WEB_ORIGIN: webOrigin, SERVER_LOG: serverLog },
    });
    if (result.stdout.includes("no-browser")) {
      if (process.env.BTS_REQUIRE_BROWSER === "1") throw new Error("Playwright has no browser");
      console.warn(`[${sample.name}] browser check skipped: no Chromium for Playwright`);
      return;
    }
    expect(result.exitCode, result.all).toBe(0);
    expect(result.stdout).toContain("passed");
  } catch (error) {
    const logs = await Promise.all([serverLog, webLog].map((file) => fs.readFile(file, "utf8")));
    throw new Error(`The browser check failed:\n${logs.join("\n---\n")}`, { cause: error });
  } finally {
    for (const app of apps) app.kill("SIGTERM");
    await Promise.all(apps);
    await fs.remove(probe);
  }
}
