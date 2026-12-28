import type { ProjectConfig } from "@better-t-stack/types";

import type { VirtualFileSystem } from "../core/virtual-fs";
import { processSingleTemplate, type TemplateData } from "../template-handlers/utils";
import {
  appOfEnvFile,
  BOOTSTRAP_DEFAULTS_MARKER,
  BOOTSTRAP_FILE,
  type BootstrapDefaults,
  localEnvValues,
  serializeBootstrapDefaults,
} from "../utils/bootstrap-defaults";

type Package = { scripts?: Record<string, string> };

const VERIFY_FRESH_FILE = "scripts/verify-fresh.ts";
const CHECK_SETUP_FILE = "scripts/check-setup.ts";

/** Local values of each app's generated `.env`, for apps that have an `.env.example`. */
function localDefaults(vfs: VirtualFileSystem): BootstrapDefaults {
  const defaults: BootstrapDefaults = new Map();
  for (const file of vfs.getAllFiles()) {
    const app = appOfEnvFile(file);
    if (!app || !vfs.exists(`${app}/.env.example`)) continue;
    defaults.set(app, localEnvValues(vfs.readFile(file) ?? ""));
  }
  return defaults;
}

/** Whether the project gets a `bootstrap` script: some app has an example and local `.env`. */
export function hasBootstrap(vfs: VirtualFileSystem, config: ProjectConfig): boolean {
  if (config.addons.includes("varlock") || config.backend === "convex") return false;
  return localDefaults(vfs).size > 0;
}

/** README lines for the bootstrap step, matched to what the script does for this stack. */
export function bootstrapReadmeSection(
  config: ProjectConfig,
  scripts: Record<string, string>,
): string {
  const steps = ["creates each app's `.env` from its `.env.example` with local defaults"];
  if (config.auth === "better-auth") steps[0] += " and a new auth secret";
  if (config.database === "postgres") steps.push("sets the database time zone to UTC");
  const pushesSchema =
    (config.orm === "drizzle" || config.orm === "prisma") && config.dbSetup !== "d1";
  if (pushesSchema) steps.push("pushes the schema");
  const list = steps.length > 1 ? `${steps.slice(0, -1).join(", ")} and ${steps.at(-1)}` : steps[0];
  const database = pushesSchema
    ? " Pass a database URL to use a database other than the default local one."
    : "";
  const argument = config.packageManager === "npm" ? " -- [database-url]" : " [database-url]";
  const start = ["db:start", "db:local"].find((script) => pushesSchema && scripts[script]);
  const startStep = start
    ? `Next, start the local database:

\`\`\`bash
${config.packageManager} run ${start}
\`\`\`

`
    : "";
  return `
${startStep}Then prepare the local environment. This ${list}. An existing \`.env\` keeps every value it has: bootstrap only adds the keys its \`.env.example\` gained and fills empty ones, so rerun it after a pull. There is no need to copy \`.env.example\` by hand.${database}

\`\`\`bash
${config.packageManager} run bootstrap${database ? argument : ""}
\`\`\`

Something does not start? \`${config.packageManager} run check:setup\` lists what this machine lacks (tool versions, \`.env\` files, the database, the test browser) and how to repair each.
`;
}

/**
 * Root `bootstrap` script: `.env` files from their examples, a UTC Postgres database and the
 * schema pushed, so a fresh clone runs with install, bootstrap, dev. Varlock projects load
 * their own schema, and Convex owns its environment, so neither gets one.
 */
export function processBootstrap(
  vfs: VirtualFileSystem,
  templates: TemplateData,
  config: ProjectConfig,
): void {
  if (!hasBootstrap(vfs, config)) return;
  const defaults = localDefaults(vfs);
  const root = vfs.readJson<Package>("package.json");
  if (!root) return;

  processSingleTemplate(vfs, templates, "env/bootstrap.ts", BOOTSTRAP_FILE, config);
  const script = vfs.readFile(BOOTSTRAP_FILE);
  if (!script) return;
  vfs.writeFile(
    BOOTSTRAP_FILE,
    script.replace(BOOTSTRAP_DEFAULTS_MARKER, serializeBootstrapDefaults(defaults)),
  );

  // Node 22.18+ runs TypeScript files directly; Bun always has.
  const runner = config.packageManager === "bun" ? "bun" : "node";
  // verify:fresh checks a fresh clone in the order bootstrap belongs in; it needs no install.
  processSingleTemplate(vfs, templates, "env/verify-fresh.ts", VERIFY_FRESH_FILE, config);
  // check:setup names what a machine lacks; after bootstrap it finds nothing.
  processSingleTemplate(vfs, templates, "env/check-setup.ts", CHECK_SETUP_FILE, config);
  root.scripts = {
    ...root.scripts,
    "check:setup": `${runner} ${CHECK_SETUP_FILE}`,
    bootstrap: `${runner} ${BOOTSTRAP_FILE}`,
    "verify:fresh": `${runner} ${VERIFY_FRESH_FILE}`,
  };
  vfs.writeJson("package.json", root);
}

/** README line for `verify:fresh`, which comes with the bootstrap script. */
export function verifyFreshReadmeLine(config: ProjectConfig): string {
  const argument = config.packageManager === "npm" ? " -- [database-url]" : " [database-url]";
  return `- \`${config.packageManager} run verify:fresh${argument}\`: A fresh clone end to end, as CI should run it on a clean checkout: install, the local database (or the one given), \`bootstrap\`, then the checks above in order, types first (all but the browser tests and translations). It needs nothing installed to start.`;
}
