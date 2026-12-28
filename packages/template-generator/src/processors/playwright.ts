/**
 * Playwright addon: browser end-to-end tests for the web app.
 *
 * Playwright starts the servers itself. Locally those are the dev servers. In CI the app is
 * built first and the build is tested: a dev server compiles a page on its first visit, so the
 * first test of each page is slow and can time out. With accounts and a database, tests get a
 * user of their own from `e2e/fixtures.ts` instead of sharing seeded people.
 */

import type { ProjectConfig } from "@better-t-stack/types";

import type { JsonValue } from "../core/json-types";
import type { VirtualFileSystem } from "../core/virtual-fs";
import { addPackageDependency } from "../utils/add-deps";
import { getClientServerEnvVar, getPortlessNames } from "./portless";
import { appendGitignoreEntries, getWebDevPort, getWebTestKind } from "./testing";

const WEB_DIR = "apps/web";
const SERVER_PORT = 3000;
const BUILD_TIMEOUT = "300_000";
const DEV_TIMEOUT = "120_000";

type PackageManager = ProjectConfig["packageManager"];
interface PackageJson {
  scripts?: Record<string, string>;
  [key: string]: JsonValue | undefined;
}

export function processPlaywright(vfs: VirtualFileSystem, config: ProjectConfig): void {
  const webPkgPath = `${WEB_DIR}/package.json`;
  if (!getWebTestKind(config.frontend) || !vfs.exists(webPkgPath)) return;

  const withUsers = canSignUpUsers(config);
  addPackageDependency({
    vfs,
    packagePath: webPkgPath,
    // The fixtures read the server's environment and sign a token with Node's own modules.
    devDependencies: ["@playwright/test", ...(withUsers ? (["@types/node"] as const) : [])],
  });

  const pkg = vfs.readJson<PackageJson>(webPkgPath);
  if (pkg) {
    pkg.scripts = {
      ...pkg.scripts,
      "test:e2e": "playwright test",
      "test:e2e:ui": "playwright test --ui",
      "test:e2e:install": "playwright install --with-deps chromium",
    };
    vfs.writeJson(webPkgPath, pkg);
  }

  const scripts = pkg?.scripts ?? {};
  // An app Alchemy runs in dev keeps its own dev command as `dev:bare`.
  const devScript = scripts.dev ?? scripts["dev:bare"];
  vfs.writeFile(`${WEB_DIR}/playwright.config.ts`, generatePlaywrightConfig(config, devScript));
  vfs.writeFile(`${WEB_DIR}/e2e/home.spec.ts`, HOME_SPEC);
  if (withUsers) {
    vfs.writeFile(`${WEB_DIR}/e2e/fixtures.ts`, generateFixtures(config));
    if (config.addons.includes("example-feature")) {
      vfs.writeFile(`${WEB_DIR}/e2e/projects.spec.ts`, PROJECTS_SPEC);
    } else {
      vfs.writeFile(`${WEB_DIR}/e2e/dashboard.spec.ts`, DASHBOARD_SPEC);
    }
  }
  // Playwright runs inside each app, so the paths are not anchored to the repository root.
  appendGitignoreEntries(vfs, ".gitignore", [
    "# Playwright",
    "test-results",
    "playwright-report",
    "blob-report",
    "**/playwright/.cache/",
    "# Saved sign-in state from e2e setup (session cookies and tokens)",
    "**/playwright/.auth/",
    "**/e2e/.auth/",
  ]);
}

// ---------------------------------------------------------------------------
// Servers
// ---------------------------------------------------------------------------

/** Framework dev CLIs that take `--port`; the Vite-based ones also refuse to move off it. */
const E2E_DEV_COMMAND = /^(vite|vp|next|nuxt|astro|react-router)\b/;
const STRICT_PORT_CLIS = new Set(["vite", "vp", "react-router"]);

function execCommand(packageManager: PackageManager): string {
  if (packageManager === "pnpm") return "pnpm exec";
  if (packageManager === "bun") return "bun x";
  return "npx --no --";
}

/**
 * The app's dev command without its port, run through the package manager so the e2e server
 * starts on the port the config picks. Undefined when the dev script is not one framework CLI.
 */
function getE2eDevCommand(
  devScript: string | undefined,
  packageManager: PackageManager,
): string | undefined {
  const command = devScript?.replace(/\s+(?:--port|-p)[ =]\d+\b/g, "").trim();
  const cli = command === undefined ? undefined : E2E_DEV_COMMAND.exec(command)?.[1];
  if (command === undefined || cli === undefined || /[;&|]/.test(command)) return undefined;
  const strictPort = STRICT_PORT_CLIS.has(cli) ? " --strictPort" : "";
  return `${execCommand(packageManager)} ${command} --port \${port}${strictPort}`;
}

/**
 * The command that serves the app's production build, or undefined where a plain `build` leaves
 * nothing to start here: a hosting platform's own output, or static files for a desktop shell.
 * Servers without `--port` read PORT, which the config sets.
 */
function getBuiltAppCommand(config: ProjectConfig): string | undefined {
  const { addons, frontend, packageManager, webDeploy } = config;
  if (webDeploy !== "none" && webDeploy !== "docker") return undefined;
  if (addons.includes("tauri") || addons.includes("electrobun")) return undefined;
  const exec = execCommand(packageManager);
  const vitePreview = `${exec} ${addons.includes("vite-plus") ? "vp" : "vite"} preview --port \${port} --strictPort`;
  // A built server does not read `.env` itself; variables that are already set win over the file.
  const nodeServer = "node --env-file-if-exists=.env";

  if (frontend.includes("next")) return `${exec} next start --port \${port}`;
  if (frontend.includes("tanstack-router") || frontend.includes("svelte")) return vitePreview;
  if (frontend.includes("tanstack-start")) return webDeploy === "none" ? vitePreview : undefined;
  if (frontend.includes("react-router")) {
    return `${exec} react-router-serve ./build/server/index.js`;
  }
  if (frontend.includes("nuxt") || frontend.includes("solid")) {
    return `${nodeServer} .output/server/index.mjs`;
  }
  if (frontend.includes("astro")) return `${nodeServer} dist/server/entry.mjs`;
  return undefined;
}

const SEPARATE_SERVERS = new Set(["hono", "express", "fastify", "elysia"]);

/**
 * Whether a test can sign a new user up on its own: accounts in a database the test server can
 * reach, and a sign-up nobody else has to answer (a captcha, a payment provider, an invitation).
 */
export function canSignUpUsers(config: ProjectConfig): boolean {
  const { addons, backend, runtime } = config;
  const hasLocalServer =
    backend === "self" ||
    (SEPARATE_SERVERS.has(backend) && (runtime === "node" || runtime === "bun"));
  return (
    config.auth === "better-auth" &&
    config.database !== "none" &&
    hasLocalServer &&
    !config.portless &&
    !config.separateSessions &&
    (config.userRoles?.length ?? 0) === 0 &&
    (config.payments === "none" || config.payments === "stripe") &&
    (["turnstile", "recaptcha", "varlock"] as const).every((addon) => !addons.includes(addon)) &&
    ["none", "docker"].includes(config.webDeploy) &&
    ["none", "docker"].includes(config.serverDeploy)
  );
}

interface Server {
  /** Comment lines above the entry. */
  note: string[];
  devCommand: string;
  builtCommand?: string;
  url: string;
  env: [key: string, value: string][];
}

function serverEntry({ note, devCommand, builtCommand, url, env }: Server): string {
  const lines = [
    ...note.map((line) => `// ${line}`),
    ...(builtCommand
      ? ["command: isCI", `  ? \`\${build}${builtCommand}\``, `  : \`${devCommand}\`,`]
      : [`command: \`${devCommand}\`,`]),
    `url: ${url},`,
    "// Locally, a server already on the port is reused. CI starts its own, and a taken port",
    "// fails the run instead of testing whatever listens there.",
    "reuseExistingServer: !isCI,",
    `timeout: ${builtCommand ? `isCI ? ${BUILD_TIMEOUT} : ${DEV_TIMEOUT}` : DEV_TIMEOUT},`,
    ...(env.length > 0
      ? ["env: {", ...env.map(([key, value]) => `  ${key}: ${value},`), "},"]
      : []),
  ];
  return lines.join("\n");
}

const indent = (text: string, spaces: number) => text.replace(/^(?=.)/gm, () => " ".repeat(spaces));

/** `webServer`'s value: one entry, or the API server's followed by the app's. */
function webServerValue(servers: Server[]): string {
  if (servers.length === 1) {
    return `{\n${indent(serverEntry(servers[0]!), 8)}\n      }`;
  }
  const entries = servers.map(
    (server) => `        {\n${indent(serverEntry(server), 10)}\n        },`,
  );
  return `[\n${entries.join("\n")}\n      ]`;
}

const TEST_OPTIONS = `  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: isCI,
  // A test that only passes on its second try is a fault to fix, not one to hide.
  retries: 0,
  reporter: isCI ? [["github"], ["html", { open: "never" }]] : "html",`;
const TRACE = `trace: "retain-on-failure",`;
const PROJECTS = `  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],`;

function generatePlaywrightConfig(config: ProjectConfig, devScript?: string): string {
  const devCommand = config.portless
    ? undefined
    : getE2eDevCommand(devScript, config.packageManager);
  if (!devCommand) return generateFixedPlaywrightConfig(config);

  const { packageManager } = config;
  const withUsers = canSignUpUsers(config);
  const withServer = withUsers && config.backend !== "self";
  const startCommand = getBuiltAppCommand(config);
  const web: Server = {
    note: startCommand
      ? [
          "CI tests the build: a dev server compiles a page on its first visit, which can make",
          "the first test of each page time out.",
        ]
      : ["The app's dev server, pinned to this run's port."],
    devCommand,
    builtCommand: startCommand,
    url: "baseURL",
    env: [
      ...(startCommand && !startCommand.includes("${port}")
        ? ([["PORT", "String(port)"]] as Server["env"])
        : []),
      ...(withServer
        ? ([[getClientServerEnvVar(config.frontend), "serverURL"]] as Server["env"])
        : []),
      ...(withUsers && !withServer ? authServerEnv(config, "baseURL") : []),
    ],
  };
  const servers = [web];
  if (withServer) {
    servers.unshift({
      note: ["The API server the app calls."],
      devCommand: `${packageManager} run dev`,
      builtCommand: `${packageManager} run start`,
      url: "serverURL",
      env: [
        ["PORT", "String(serverPort)"],
        ...authServerEnv(config, "serverURL"),
        ["CORS_ORIGIN", "baseURL"],
      ],
    });
  }
  const webServer = webServerValue(servers).replace(
    /(\{\n\s*\/\/ The API server the app calls\.\n)(\s*)/,
    (_, start: string, space: string) => `${start}${space}cwd: "../server",\n${space}`,
  );

  return `import { defineConfig, devices } from "@playwright/test";
${withUsers ? `\nimport type { E2eOptions } from "./e2e/fixtures";\n` : ""}
// This app's own port. Another checkout of the project (a git worktree) that runs e2e at the
// same time sets E2E_PORT_OFFSET, for example to 100: its e2e servers then start on their usual
// ports plus the offset, so neither run tests the other checkout's code.
const devURL = new URL("http://localhost:${getWebDevPort(config.frontend)}");
const portOffset = Number(process.env.E2E_PORT_OFFSET ?? 0);
const port = Number(devURL.port) + portOffset;
// Point PLAYWRIGHT_BASE_URL at a deployed app to test it instead of a local server.
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? \`http://localhost:\${port}\`;
${
  withServer
    ? `const serverPort = ${SERVER_PORT} + portOffset;
// The deployed app's API server, when it has another address than the app.
const serverURL = process.env.PLAYWRIGHT_SERVER_URL ?? \`http://localhost:\${serverPort}\`;
`
    : ""
}const isCI = Boolean(process.env.CI);
${
  servers.some((server) => server.builtCommand)
    ? `// verify:fresh builds the project first and sets this, so nothing is built twice.
const build = process.env.E2E_SKIP_BUILD ? "" : "${packageManager} run build && ";
`
    : ""
}
export default defineConfig${withUsers ? "<E2eOptions>" : ""}({
${TEST_OPTIONS}
  use: {
    baseURL,${withUsers ? `\n    ${withServer ? "serverURL" : "serverURL: baseURL"},` : ""}
    ${TRACE}
  },
${PROJECTS}
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : ${webServer},
});
`;
}

/** What Better Auth needs to answer on the address this run uses. */
function authServerEnv(config: ProjectConfig, url: string): Server["env"] {
  const env: Server["env"] = [["BETTER_AUTH_URL", url]];
  // A production build refuses to log an email it has no provider for; sign-up sends one.
  if (requiresVerification(config)) env.push(["AUTH_EMAIL_DEV_LOG", `"true"`]);
  return env;
}

/** Portless (and unrecognised dev scripts): the dev server keeps the address it always has. */
function generateFixedPlaywrightConfig(config: ProjectConfig): string {
  const devCommand = `${config.packageManager} run dev`;
  const defaultBaseUrl = config.portless
    ? `https://${getPortlessNames(config.projectName).web}.localhost`
    : `http://localhost:${getWebDevPort(config.frontend)}`;
  const withUsers = canSignUpUsers(config);
  const serverURL = config.backend === "self" ? "baseURL" : `"http://localhost:${SERVER_PORT}"`;

  return `import { defineConfig, devices } from "@playwright/test";
${withUsers ? `\nimport type { E2eOptions } from "./e2e/fixtures";\n` : ""}
// Point PLAYWRIGHT_BASE_URL at a deployed app to test it instead of a local
// dev server.
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? ${JSON.stringify(defaultBaseUrl)};
const isCI = Boolean(process.env.CI);

export default defineConfig${withUsers ? "<E2eOptions>" : ""}({
${TEST_OPTIONS}
  use: {
    baseURL,${withUsers ? `\n    serverURL: process.env.PLAYWRIGHT_SERVER_URL ?? ${serverURL},` : ""}
    ${TRACE}${config.portless ? "\n    ignoreHTTPSErrors: true," : ""}
  },
${PROJECTS}
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : {
        command: ${JSON.stringify(devCommand)},
        url: baseURL,
        reuseExistingServer: !isCI,
        timeout: ${DEV_TIMEOUT},${config.portless ? "\n        ignoreHTTPSErrors: true," : ""}
      },
});
`;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

const HOME_SPEC = `import { expect, test } from "@playwright/test";

test("home page renders", async ({ page }) => {
  const response = await page.goto("/");

  expect(response?.ok()).toBe(true);
  await expect(page.locator("body")).toBeVisible();
});
`;

/** Accounts that must confirm their address before they can sign in. */
function requiresVerification({ addons }: ProjectConfig): boolean {
  return addons.includes("auth-emails") || addons.includes("auth-email-otp");
}

function generateFixtures(config: ProjectConfig): string {
  const verifies = requiresVerification(config);
  const hasOrganization = config.addons.includes("auth-organization");
  const envFile = config.backend === "self" ? "../.env" : "../../server/.env";

  const nodeImports = verifies
    ? `import { createHmac, randomInt, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";
`
    : `import { randomInt, randomUUID } from "node:crypto";
`;

  const verification = verifies
    ? `
/** The secret the server signs its links with; bootstrap writes it to the server's .env. */
function authSecret(): string {
  const file = join(import.meta.dirname, "${envFile}");
  const secret =
    process.env.BETTER_AUTH_SECRET ??
    (existsSync(file) ? parseEnv(readFileSync(file, "utf8")).BETTER_AUTH_SECRET : undefined);
  if (!secret) throw new Error("BETTER_AUTH_SECRET is not set: run bootstrap first.");
  return secret;
}

/** The token of the link in the verification email, which no test inbox receives. */
function verificationToken(email: string, userId: string): string {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const issuedAt = Math.floor(Date.now() / 1000);
  const payload = { email, userId, iat: issuedAt, exp: issuedAt + 3600 };
  const content = \`\${encode({ alg: "HS256" })}.\${encode(payload)}\`;
  const signature = createHmac("sha256", authSecret()).update(content).digest("base64url");
  return \`\${content}.\${signature}\`;
}
`
    : "";

  return `${nodeImports}
import { type APIResponse, test as base, expect } from "@playwright/test";

/*
 * Data for one test. Tests run side by side, so a test never shares an account${hasOrganization ? " or an organization" : ""}
 * with another: it asks for \`user\` and gets a new one, already signed in to \`page\`.
 */

export interface E2eOptions {
  /** Where the API answers; playwright.config.ts sets it. */
  serverURL: string;
}

interface TestUser {
  name: string;
  email: string;
  password: string;
}
${
  hasOrganization
    ? `
interface TestOrganization {
  name: string;
  slug: string;
}
`
    : ""
}
interface Fixtures {
  /** The address this test's requests to Better Auth come from. */
  address: string;
  /** Posts to Better Auth with this test's cookies, which \`page\` shares. */
  authApi: (path: string, data: object) => Promise<APIResponse>;
  /** A new account, signed in. */
  user: TestUser;${
    hasOrganization
      ? `
  /** A new organization owned by \`user\`, and the active one. */
  organization: TestOrganization;`
      : ""
  }
}

/**
 * An address of its own for each test (10.0.0.0/8 is private). Sign-ups are limited per
 * address, and that limit stays on: many tests from one address would reach it.
 */
function testAddress(): string {
  return \`10.\${randomInt(256)}.\${randomInt(256)}.\${randomInt(1, 255)}\`;
}
${verification}
export const test = base.extend<Fixtures & E2eOptions>({
  serverURL: ["", { option: true }],

  address: async ({ context, serverURL }, use) => {
    const address = testAddress();
    // What the page itself asks Better Auth counts for this address too.
    await context.route(\`\${serverURL}/api/auth/**\`, (route) =>
      route.continue({ headers: { ...route.request().headers(), "x-forwarded-for": address } }),
    );
    await use(address);
  },

  authApi: async ({ context, address, baseURL, serverURL }, use) => {
    const headers = { Origin: baseURL ?? serverURL, "X-Forwarded-For": address };
    await use(async (path, data) => {
      const response = await context.request.post(\`\${serverURL}/api/auth\${path}\`, {
        data,
        headers,
      });
      expect(response.ok(), \`\${path}: \${response.status()} \${await response.text()}\`).toBe(true);
      return response;
    });
  },

  user: async ({ authApi${verifies ? ", context, serverURL" : ""} }, use) => {
    const id = randomUUID();
    const user = {
      name: \`Test user \${id.slice(0, 8)}\`,
      email: \`e2e-\${id}@example.com\`,
      password: randomUUID(),
    };
    ${
      verifies
        ? `const signUp = await authApi("/sign-up/email", user);
    // Confirms the address the way the link in the email does.
    const body: { user: { id: string } } = await signUp.json();
    await context.request.get(\`\${serverURL}/api/auth/verify-email\`, {
      params: { token: verificationToken(user.email, body.user.id) },
    });
    await authApi("/sign-in/email", { email: user.email, password: user.password });`
        : `await authApi("/sign-up/email", user);`
    }
    await use(user);
  },${
    hasOrganization
      ? `

  organization: async ({ authApi, user }, use) => {
    const organization = { name: \`\${user.name}'s team\`, slug: \`e2e-\${randomUUID()}\` };
    // Creating an organization makes it the active one.
    await authApi("/organization/create", organization);
    await use(organization);
  },`
      : ""
  }
});

export { expect } from "@playwright/test";
`;
}

const DASHBOARD_SPEC = `import { expect, test } from "./fixtures";

test("a signed-in user sees the dashboard", async ({ page, user }) => {
  await page.goto("/dashboard");

  await expect(page.getByText(user.name).first()).toBeVisible();
});

test("a visitor is sent to the sign-in page", async ({ page }) => {
  await page.goto("/dashboard");

  await expect(page).toHaveURL(/\\/login/u);
});
`;

const PROJECTS_SPEC = `import { expect, test } from "./fixtures";

test("a new organization starts without projects", async ({ page, organization }) => {
  await page.goto("/projects");

  await expect(page.getByText("No projects yet")).toBeVisible();
  await expect(page.getByRole("option", { name: organization.name })).toBeAttached();
});

test("a project appears in the list once it is created", async ({ page, organization }) => {
  const name = \`Launch \${organization.slug}\`;
  await page.goto("/projects/new");
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Create project" }).click();

  await expect(page).toHaveURL(/\\/projects$/u);
  await expect(page.getByRole("link", { name })).toBeVisible();
});
`;
