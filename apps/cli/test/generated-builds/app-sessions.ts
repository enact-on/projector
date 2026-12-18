import { expect } from "bun:test";
import path from "node:path";
import { parseEnv } from "node:util";

import { execa } from "execa";
import fs from "fs-extra";
import { z } from "zod";

import { commandTimeoutMs, fetchWhenReady, getAvailablePort, runCommand } from "./harness";
import type { SelectedBuildSample } from "./samples";

const PASSWORD = "Generated-sessions-password-2026";
const SESSION_COOKIE = /\.session_token$/u;

/**
 * One browser: a single cookie jar for the API host, as a browser keeps it. Every app's requests
 * carry every cookie the API set; only the Origin header says which app sent them.
 */
class Browser {
  readonly cookies = new Map<string, string>();

  constructor(private readonly server: string) {}

  private headers(origin: string) {
    return {
      "content-type": "application/json",
      origin,
      cookie: [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; "),
    };
  }

  async auth(origin: string, basePath: string, endpoint: string, body?: Record<string, string>) {
    const response = await fetch(`${this.server}${basePath}${endpoint}`, {
      method: body === undefined ? "GET" : "POST",
      headers: this.headers(origin),
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(";")[0]!;
      const separator = pair.indexOf("=");
      const value = pair.slice(separator + 1);
      if (value === "") this.cookies.delete(pair.slice(0, separator));
      else this.cookies.set(pair.slice(0, separator), value);
    }
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  }

  /** The signed-in user's email as `basePath`'s instance sees it from `origin`, or null. */
  async sessionEmail(origin: string, basePath: string) {
    const { body } = await this.auth(origin, basePath, "/get-session");
    return (
      z
        .object({ user: z.object({ email: z.string() }) })
        .nullable()
        .parse(body)?.user.email ?? null
    );
  }

  async call(origin: string, procedure: string) {
    const response = await fetch(`${this.server}/trpc/${procedure}`, {
      headers: this.headers(origin),
      signal: AbortSignal.timeout(10_000),
    });
    await response.text();
    return response.status;
  }

  sessionCookies() {
    return [...this.cookies.keys()].filter((name) => SESSION_COOKIE.test(name)).sort();
  }
}

/**
 * Boots a project whose web apps each sign in through their own Better Auth instance and checks
 * that a session made in one app never opens another, in one browser that holds both cookies:
 * each instance reads only its own cookie, refuses sign-in from another app's origin, rejects
 * another app's cookie under its own name (a different signing secret), and API calls use the
 * session of the app that sends them. Signing out of one app leaves the other signed in.
 */
export async function bootAndValidateAppSessionsRuntime(
  sample: SelectedBuildSample,
  projectDir: string,
) {
  if (!sample.checks.includes("app-sessions-runtime")) return;
  const appDir = path.join(projectDir, "apps/server");
  await runCommand(sample.name, path.join(projectDir, "packages/db"), sample.packageManager, [
    "run",
    "db:push",
  ]);
  const env = parseEnv(await fs.readFile(path.join(appDir, ".env"), "utf8"));
  const web = z.string().parse(env.CORS_ORIGIN);
  const admin = z
    .string()
    .regex(/^admin=/u)
    .parse(env.APP_ORIGINS)
    .slice("admin=".length);

  const port = await getAvailablePort();
  const server = `http://127.0.0.1:${port}`;
  const runtime = execa(sample.packageManager, ["run", "start"], {
    cwd: appDir,
    all: true,
    reject: false,
    timeout: commandTimeoutMs,
    killDescendants: true,
    env: {
      ...process.env,
      // bun test sets NODE_ENV=test, under which Better Auth skips its origin checks.
      NODE_ENV: "development",
      BETTER_AUTH_URL: server,
      HOST: "127.0.0.1",
      PORT: String(port),
    },
  });
  const WEB = "/api/auth";
  const ADMIN = "/api/admin-auth";

  try {
    expect((await fetchWhenReady(`${server}/api/auth/ok`))?.status).toBe(200);
    expect((await fetch(`${server}${ADMIN}/ok`)).status).toBe(200);
    const browser = new Browser(server);

    // Signed up in the web app: the admin app, in the same browser, is signed out.
    const signUp = await browser.auth(web, WEB, "/sign-up/email", {
      email: "alice@example.test",
      password: PASSWORD,
      name: "Alice",
    });
    expect(signUp.status).toBe(200);
    expect(browser.sessionCookies()).toEqual(["better-auth.session_token"]);
    expect(await browser.sessionEmail(web, WEB)).toBe("alice@example.test");
    expect(await browser.sessionEmail(admin, ADMIN)).toBeNull();
    expect(await browser.call(web, "privateData")).toBe(200);
    expect(await browser.call(admin, "privateData")).toBe(401);

    // The web app's cookie, renamed for the admin app, fails the admin instance's signature.
    const forged = new Browser(server);
    forged.cookies.set("admin.session_token", browser.cookies.get("better-auth.session_token")!);
    expect(await forged.sessionEmail(admin, ADMIN)).toBeNull();
    expect(await forged.call(admin, "privateData")).toBe(401);

    // The admin app's sign-in refuses the web app's origin, and accepts its own.
    const credentials = { email: "alice@example.test", password: PASSWORD };
    expect((await browser.auth(web, ADMIN, "/sign-in/email", credentials)).status).toBe(403);
    expect((await browser.auth(admin, ADMIN, "/sign-in/email", credentials)).status).toBe(200);
    expect(browser.sessionCookies()).toEqual(["admin.session_token", "better-auth.session_token"]);
    expect(await browser.sessionEmail(admin, ADMIN)).toBe("alice@example.test");
    expect(await browser.call(admin, "privateData")).toBe(200);

    // Signing out of the web app leaves the admin app's session alone.
    expect((await browser.auth(web, WEB, "/sign-out", {})).status).toBe(200);
    expect(await browser.sessionEmail(web, WEB)).toBeNull();
    expect(await browser.call(web, "privateData")).toBe(401);
    expect(await browser.sessionEmail(admin, ADMIN)).toBe("alice@example.test");
    expect(await browser.call(admin, "privateData")).toBe(200);
  } catch (error) {
    runtime.kill("SIGTERM");
    const result = await runtime;
    throw new Error(`App sessions runtime failed:\n${result.all}`, { cause: error });
  } finally {
    runtime.kill("SIGTERM");
    await runtime;
  }
}
