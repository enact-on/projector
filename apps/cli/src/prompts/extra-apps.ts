import type { ExtraApp } from "@better-t-stack/types";
import { log, text } from "@clack/prompts";
import pc from "picocolors";

import { validateExtraApps } from "../helpers/core/create-apps";
import type { ProjectConfig, Runtime } from "../types";
import { TASK_RUNNER_ADDONS } from "../utils/compatibility-rules";
import { UserCancelledError } from "../utils/errors";
import {
  CATEGORY_OPTIONS,
  FRAMEWORK_MESSAGES,
  frameworkOptions,
  resolveGenerateSelection,
  validateAppName,
  type GenerateCategory,
} from "./generate";
import { isCancel, isGoBack, navigableConfirm, navigableSelect } from "./navigable";

/** Folders the first app of each kind always takes. */
const CANONICAL_FOLDERS = ["web", "server", "native"];

const DEFAULT_NAMES = new Map<GenerateCategory, string>([
  ["frontend", "admin"],
  ["backend", "api"],
  ["mobile", "mobile"],
]);

function cancelled(): never {
  throw new UserCancelledError({ message: "Operation cancelled" });
}

function hasTaskRunner(config: ProjectConfig): boolean {
  return TASK_RUNNER_ADDONS.some((addon) => config.addons.includes(addon));
}

/** Projects with several apps need a task runner; Turborepo is the default. */
function withTurborepo(config: ProjectConfig): ProjectConfig {
  return {
    ...config,
    addons: [...config.addons.filter((addon) => addon !== "none"), "turborepo"],
  };
}

function freeName(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  let index = 2;
  while (taken.has(`${base}-${index}`)) index++;
  return `${base}-${index}`;
}

async function promptRuntime(config: ProjectConfig): Promise<Runtime | symbol> {
  const initial: Runtime = config.runtime === "node" ? "node" : "bun";
  return navigableSelect<Runtime>({
    message: "Which runtime should this backend use?",
    options: [
      { value: "bun", label: "Bun" },
      { value: "node", label: "Node.js" },
    ],
    initialValue: initial,
  });
}

/** One extra app, or undefined when the user goes back to "Add another app?". */
async function promptExtraApp(
  config: ProjectConfig,
  taken: ReadonlySet<string>,
): Promise<ExtraApp | undefined> {
  while (true) {
    const category = await navigableSelect<GenerateCategory>({
      message: "What kind of app?",
      options: CATEGORY_OPTIONS,
      initialValue: "frontend",
    });
    if (isCancel(category)) cancelled();
    if (isGoBack(category)) return undefined;

    const options = frameworkOptions(category);
    const framework = await navigableSelect<string>({
      message: FRAMEWORK_MESSAGES[category],
      options,
      initialValue: options[0]?.value,
    });
    if (isCancel(framework)) cancelled();
    if (isGoBack(framework)) continue;
    const resolved = resolveGenerateSelection({ category, framework });

    let runtime: Runtime | undefined;
    if (resolved.kind === "backend") {
      const choice = await promptRuntime(config);
      if (isCancel(choice)) cancelled();
      if (isGoBack(choice)) continue;
      runtime = choice;
    }

    const suggested = freeName(DEFAULT_NAMES.get(category) ?? "app", taken);
    const nameResponse = await text({
      message: "Folder name under apps/?",
      placeholder: suggested,
      defaultValue: suggested,
      validate: (value) => {
        const name = String(value ?? "").trim() || suggested;
        if (taken.has(name)) return `apps/${name} is already taken`;
        return validateAppName(name);
      },
    });
    if (isCancel(nameResponse)) cancelled();
    const name = String(nameResponse).trim() || suggested;

    if (resolved.kind === "backend" && resolved.backend !== undefined) {
      const app: ExtraApp = { kind: "backend", name, backend: resolved.backend };
      if (runtime !== undefined) app.runtime = runtime;
      return app;
    }
    if (resolved.frontend === undefined) continue;
    return resolved.kind === "mobile"
      ? { kind: "mobile", name, frontend: resolved.frontend }
      : { kind: "frontend", name, frontend: resolved.frontend };
  }
}

/**
 * After the main questions, offers to add more apps (a second web app, extra
 * backends, another mobile app), checking each one against the project as it
 * is added.
 */
export async function promptExtraApps(
  config: ProjectConfig,
): Promise<{ config: ProjectConfig; extraApps: ExtraApp[] }> {
  const extraApps: ExtraApp[] = [];
  let current = config;
  while (true) {
    const more = await navigableConfirm({
      message:
        extraApps.length === 0
          ? "Add another app? (a second web app, backend or mobile app)"
          : "Add another app?",
      initialValue: false,
    });
    if (isCancel(more)) cancelled();
    if (isGoBack(more) || !more) break;

    const taken = new Set([...CANONICAL_FOLDERS, ...extraApps.map((app) => app.name)]);
    const app = await promptExtraApp(current, taken);
    if (app === undefined) continue;

    const candidate = hasTaskRunner(current) ? current : withTurborepo(current);
    const check = validateExtraApps(candidate, [app]);
    if (check.isErr()) {
      log.error(check.error.message);
      continue;
    }
    if (candidate !== current) {
      log.info(pc.dim("Added Turborepo: a project with several apps needs a task runner."));
      current = candidate;
    }
    extraApps.push(app);
    log.success(`apps/${app.name} added`);
  }
  return { config: current, extraApps };
}
