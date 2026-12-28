import { getOrganizationFeatureIssue, type ProjectConfig } from "@better-t-stack/types";

import type { VirtualFileSystem } from "../core/virtual-fs";
import { projectorCommand } from "../utils/projector-cli";
import { DESIGN_MD_PATH } from "./design-md-generator";
import { hasLinter } from "./github-actions";

/*
 * AGENTS.md: what a coding agent needs before its first change, which the README buries among
 * setup and configuration. Every line comes from what this project has, and it stays short,
 * because agents read all of it at the start of every session.
 */

export const AGENTS_MD_PATH = "AGENTS.md";

/** What each workspace is for; folders the project lacks are left out. */
const WORKSPACES: [dir: string, purpose: string][] = [
  ["apps/web", "the web app"],
  ["apps/server", "the API server: routes, middleware and environment"],
  ["apps/native", "the Expo app"],
  ["apps/docs", "the documentation site"],
  ["apps/fumadocs", "the documentation site"],
  ["packages/api", "API procedures, shared by every app"],
  ["packages/auth", "the Better Auth configuration and permissions"],
  ["packages/db", "the database schema, queries and migrations"],
  ["packages/backend", "Convex functions and schema"],
  ["packages/email", "email templates and sending"],
  ["packages/i18n", "locales, message catalogs and formatters"],
  ["packages/ui", "shared UI components and design tokens"],
  ["packages/infra", "the deployment (Alchemy)"],
  ["packages/config", "the shared TypeScript config"],
];

/** Scripts that check a change, in the order to run them. */
const CHECKS = [
  "check-types",
  "test",
  "lint",
  "lint:unused",
  "lint:architecture",
  "lint:deps",
  "build",
];

export function processAgentsMd(vfs: VirtualFileSystem, config: ProjectConfig): void {
  if (vfs.exists(AGENTS_MD_PATH)) return;
  const scripts = vfs.readJson<{ scripts?: Record<string, string> }>("package.json")?.scripts ?? {};
  const sections = [
    `# ${config.projectName}`,
    "Guidance for coding agents. Setup, configuration and deployment are in README.md.",
    layoutSection(vfs, config),
    commandsSection(vfs, config, scripts),
    changesSection(vfs, config, scripts),
  ];
  vfs.writeFile(AGENTS_MD_PATH, `${sections.join("\n\n")}\n`);
}

const EXTRA_APPS = {
  frontend: "another web app",
  backend: "another server",
  mobile: "another mobile app",
} as const;

const layoutLine = (dir: string, purpose: string) => `- \`${dir}\`: ${purpose}`;

function layoutSection(vfs: VirtualFileSystem, config: ProjectConfig): string {
  const lines = WORKSPACES.filter(([dir]) => vfs.exists(`${dir}/package.json`)).map(
    ([dir, purpose]) => layoutLine(dir, purpose),
  );
  let guide = `## Layout\n\n${lines.join("\n")}`;
  for (const { name, kind } of config.extraApps ?? []) {
    guide = addAppToAgentsMd(guide, name, kind) ?? guide;
  }
  return guide;
}

/** Lists a new app below the ones AGENTS.md names; undefined when it lists none. */
export function addAppToAgentsMd(
  guide: string | undefined,
  name: string,
  kind: keyof typeof EXTRA_APPS,
): string | undefined {
  const last = guide?.match(/^- `apps\/[^`]+`:.*$/gmu)?.at(-1);
  if (guide === undefined || last === undefined) return undefined;
  return guide.replace(last, () => `${last}\n${layoutLine(`apps/${name}`, EXTRA_APPS[kind])}`);
}

function commandsSection(
  vfs: VirtualFileSystem,
  config: ProjectConfig,
  scripts: Record<string, string>,
): string {
  const { packageManager } = config;
  const run = (script: string) => `\`${packageManager} run ${script}\``;
  const lines = [`- Install: \`${packageManager} install\``];
  if (scripts.bootstrap) {
    lines.push(
      `- Prepare a fresh clone: ${run("bootstrap")}. It never overwrites values in \`.env\`.`,
    );
  }
  if (scripts["check:setup"]) {
    lines.push(`- Find what the machine lacks: ${run("check:setup")}. It changes nothing.`);
  }
  lines.push(`- Develop: ${run("dev")}`);
  if (scripts["db:seed"]) {
    lines.push(`- Demo data: ${run("db:seed")}. It prints the accounts to sign in with.`);
  }
  if (config.addons.includes("ultracite")) {
    const exec = { bun: "bunx", pnpm: "pnpm exec", npm: "npx" }[packageManager];
    lines.push(`- Fix lint and formatting: \`${exec} ultracite fix\``);
  } else if (hasLinter(config)) {
    lines.push(
      `- Fix lint and formatting: ${run(config.addons.includes("vite-plus") ? "format" : "check")}`,
    );
  }
  const checks = CHECKS.filter((script) => scripts[script]).map(run);
  lines.push(`- Check a change: ${checks.join(", ")}`);
  if (vfs.exists("packages/api/vitest.config.ts")) {
    lines.push(
      `- One test file: \`cd packages/api && ${packageManager === "npm" ? "npm test --" : `${packageManager} run test`} src/routers/index.test.ts\``,
    );
  }
  if (scripts["verify:fresh"]) {
    lines.push(`- Everything on a clean checkout, as CI does: ${run("verify:fresh")}`);
  }
  if (config.addons.includes("turborepo") && scripts["db:push"]?.startsWith("turbo ")) {
    const direct = {
      bun: "bun run --cwd packages/db db:push",
      pnpm: "pnpm --filter ./packages/db run db:push",
      npm: "npm run db:push -w packages/db",
    }[packageManager];
    lines.push(
      `- Turborepo runs interactive scripts such as \`db:push\` only in a terminal. Without one, use \`${direct}\`.`,
    );
  }
  return `## Commands\n\n${lines.join("\n")}`;
}

function changesSection(
  vfs: VirtualFileSystem,
  config: ProjectConfig,
  scripts: Record<string, string>,
): string {
  const has = (addon: ProjectConfig["addons"][number]) => config.addons.includes(addon);
  const run = (script: string) => `\`${config.packageManager} run ${script}\``;
  const lines: string[] = [];

  const hasNext = config.frontend.includes("next");
  if (hasNext && getOrganizationFeatureIssue(config) === undefined) {
    lines.push(
      `- **New feature with its own data**: start from \`${projectorCommand("generate resource --name invoice --fields title:string amount:decimal")}\`. It writes the table, queries, router, permissions, screens and tests.`,
    );
    if (has("example-feature")) {
      lines.push(
        "  Projects are the finished example: follow `projects` in `packages/db`, `packages/api` and `apps/web`.",
      );
    }
  }
  if (vfs.exists("packages/api/src/routers/index.ts")) {
    const guards = ["protectedProcedure"];
    if (config.auth === "none") guards.length = 0;
    if (config.auth === "better-auth" && has("auth-organization")) {
      guards.push("orgProcedure", "orgPermissionProcedure");
    }
    if (config.auth === "better-auth" && has("auth-admin")) guards.push("adminProcedure");
    lines.push(
      `- **API**: one file per feature in \`packages/api/src/routers\`, mounted in \`index.ts\`.${
        guards.length > 0
          ? ` Build procedures on ${guards.map((guard) => `\`${guard}\``).join(", ")}; anything anyone may call goes in \`public.ts\`.`
          : ""
      }`,
    );
  }
  if (config.rls) {
    lines.push(
      "- **Tenant data**: make tables with `tenantTable`, and query them inside `context.withTenant`. Outside it, row-level security returns no rows.",
    );
  } else if (config.auth === "better-auth" && has("auth-organization") && config.api !== "none") {
    lines.push("- **Tenant data**: filter every query by `context.organization.id`.");
  }
  if (scripts["db:push"]) {
    const migrations = scripts["db:generate"] && config.orm === "drizzle";
    lines.push(
      `- **Database**: change the schema in \`packages/db\`, then run ${run("db:push")}.${migrations ? ` Production gets migrations from ${run("db:generate")}.` : ""}`,
    );
  }
  if (scripts["auth:generate"]) {
    lines.push(
      `- **Auth tables** are generated: change the Better Auth config, then run ${run("auth:generate")}.`,
    );
  }
  if (vfs.exists("packages/ui/components.json")) {
    lines.push(
      `- **UI**: add components with \`npx shadcn@latest add <name> -c packages/ui\`. Use the color tokens from \`packages/ui/src/styles/globals.css\`${vfs.exists(DESIGN_MD_PATH) ? " (listed in DESIGN.md)" : ""}, never raw colors.`,
    );
  }
  if (config.i18n === "i18next") {
    lines.push(
      `- **Text on screen** goes through \`t("English text")\`; then run ${run("i18n:extract")}. Format dates and numbers with the helpers in \`packages/i18n\`.`,
    );
  } else if (config.i18n !== "none") {
    lines.push(
      "- **Text on screen** goes through the message catalogs; see Internationalization in README.md. Format dates and numbers with the helpers in `packages/i18n`.",
    );
  }
  const declared = has("env-check")
    ? "`src/env.schema.ts`"
    : has("varlock")
      ? "`.env.schema`"
      : undefined;
  lines.push(
    `- **Environment variables**: ${declared ? `declare them in the app's ${declared} and` : "add them to the app's env file in `src` and"} list them in \`.env.example\` without secrets. Never commit \`.env\`.`,
  );
  if (vfs.exists("pnpm-workspace.yaml") || config.packageManager === "bun") {
    const file = config.packageManager === "pnpm" ? "pnpm-workspace.yaml" : "the root package.json";
    lines.push(
      `- **Dependency versions** shared by several workspaces live in the catalog in ${file}.`,
    );
  }
  if (has("strict-hooks")) {
    lines.push(
      "- **Git hooks** check the types on commit and the affected workspaces on push. Fix what they report; do not pass `--no-verify`.",
    );
  }
  if (has("commitlint")) {
    lines.push(
      "- **Commit messages** follow Conventional Commits, such as `feat(web): add invoices`.",
    );
  }
  return `## Making changes\n\n${lines.join("\n")}`;
}
