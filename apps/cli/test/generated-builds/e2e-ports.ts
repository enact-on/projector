import { expect } from "bun:test";
import { createServer } from "node:http";
import path from "node:path";

import { execa } from "execa";
import fs from "fs-extra";

import type { SelectedBuildSample } from "./samples";

/** Checks the run reached its own checkout's server on its own port. */
const PORT_SPEC = `import { expect, test } from "@playwright/test";

test("serves this checkout's app on this run's port", async ({ request, baseURL }) => {
  expect(new URL(baseURL ?? "").port).toBe(process.env.EXPECTED_PORT);
  const response = await request.get("/");
  expect(response.ok()).toBe(true);
  expect(await response.text()).toContain(\`content="\${process.env.EXPECTED_CHECKOUT}"\`);
});
`;

/** The extra app runs alone: it only has to start on its moved port. */
const MOVED_PORT_SPEC = `import { expect, test } from "@playwright/test";

test("serves the app on this run's port", async ({ request, baseURL }) => {
  expect(new URL(baseURL ?? "").port).toBe(process.env.EXPECTED_PORT);
  expect((await request.get("/")).ok()).toBe(true);
});
`;

const E2E_TIMEOUT_MS = 240_000;
/** Build output and caches a second checkout starts without. */
const CHECKOUT_SKIP = /[\\/](?:\.vite|\.turbo|\.next|dist|test-results|playwright-report)$/;

/**
 * A second checkout of the project beside it, as `git worktree add` makes one: the root files
 * and the web app are copied, while installed dependencies and shared packages are linked.
 */
async function addCheckout(projectDir: string): Promise<string> {
  const checkout = `${projectDir}-worktree`;
  await fs.remove(checkout);
  await fs.ensureDir(checkout);
  for (const entry of await fs.readdir(projectDir)) {
    const source = path.join(projectDir, entry);
    const target = path.join(checkout, entry);
    if (entry === "node_modules" || entry === "packages") {
      await fs.symlink(source, target, "junction");
    } else if (entry !== "apps" && !CHECKOUT_SKIP.test(source)) {
      await fs.copy(source, target);
    }
  }
  await fs.copy(path.join(projectDir, "apps/web"), path.join(checkout, "apps/web"), {
    filter: (source) => !CHECKOUT_SKIP.test(source),
  });
  return checkout;
}

async function markCheckout(appDir: string, marker: string) {
  const indexFile = path.join(appDir, "index.html");
  const html = await fs.readFile(indexFile, "utf8");
  await fs.writeFile(
    indexFile,
    html.replace("<head>", `<head>\n    <meta name="e2e-checkout" content="${marker}" />`),
  );
  await fs.writeFile(path.join(appDir, "e2e/port.spec.ts"), PORT_SPEC);
}

function playwright(
  sample: SelectedBuildSample,
  appDir: string,
  run: { offset: number; port: number; checkout: string },
  timeout = E2E_TIMEOUT_MS,
) {
  const inherited = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] =>
        !["PLAYWRIGHT_BASE_URL", "NODE_ENV"].includes(entry[0]) && entry[1] !== undefined,
    ),
  );
  return execa(sample.packageManager, ["exec", "playwright", "test", "e2e/port.spec.ts"], {
    cwd: appDir,
    all: true,
    reject: false,
    timeout,
    extendEnv: false,
    env: {
      ...inherited,
      // CI: no reuse of a server this run did not start.
      CI: "1",
      E2E_PORT_OFFSET: String(run.offset),
      EXPECTED_PORT: String(run.port),
      EXPECTED_CHECKOUT: run.checkout,
    },
  });
}

/**
 * Parallel worktrees run e2e at once. Two checkouts of the web app run Playwright concurrently
 * with different E2E_PORT_OFFSET values, and each reaches its own checkout's server; a run whose
 * port is taken fails at once instead of testing whatever listens there; the extra Next.js app
 * moves too. Uses Playwright's request fixture, so no browser is needed.
 */
export async function validateE2ePorts(sample: SelectedBuildSample, projectDir: string) {
  if (!sample.checks.includes("e2e-ports")) return;
  const webPort = 3001;
  const adminPort = 3002;
  const web = path.join(projectDir, "apps/web");
  const admin = path.join(projectDir, "apps/admin");
  const checkout = await addCheckout(projectDir);
  const otherWeb = path.join(checkout, "apps/web");
  await markCheckout(web, "first");
  await markCheckout(otherWeb, "second");
  await fs.writeFile(path.join(admin, "e2e/port.spec.ts"), MOVED_PORT_SPEC);

  // Another checkout's dev server, answering on every interface.
  const blocker = createServer((_request, response) => response.end("another checkout"));
  try {
    const runs = await Promise.all([
      playwright(sample, web, { offset: 0, port: webPort, checkout: "first" }),
      playwright(sample, otherWeb, { offset: 100, port: webPort + 100, checkout: "second" }),
    ]);
    for (const run of runs) expect(run.exitCode, run.all).toBe(0);

    // Something else listens on the port: the run stops instead of testing it.
    const taken = webPort + 200;
    await new Promise<void>((resolve) => blocker.listen(taken, resolve));
    const startedAt = Date.now();
    const blocked = await playwright(
      sample,
      web,
      { offset: 200, port: taken, checkout: "first" },
      60_000,
    );
    expect(blocked.exitCode, blocked.all).not.toBe(0);
    expect(blocked.all).toContain("already used");
    expect(Date.now() - startedAt).toBeLessThan(60_000);

    const moved = await playwright(sample, admin, {
      offset: 100,
      port: adminPort + 100,
      checkout: "",
    });
    expect(moved.exitCode, moved.all).toBe(0);
  } finally {
    blocker.close();
    await fs.remove(checkout);
    for (const app of [web, admin]) await fs.remove(path.join(app, "e2e/port.spec.ts"));
  }
}
