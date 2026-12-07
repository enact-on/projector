import type { ProjectConfig } from "@better-t-stack/types";

import { splitCloudflareWebEnvEntries } from "./alchemy/env";
import { createAlchemyDeploymentPlan } from "./alchemy/plan";
import { writeAstro } from "./alchemy/web";
import { createAlchemyWriter } from "./alchemy/writer";

export const ALCHEMY_RUN_FILE = "packages/infra/alchemy.run.ts";

const CONFIG_IMPORT = 'import * as Config from "effect/Config";';
const EFFECT_IMPORT = 'import * as Effect from "effect/Effect";';

/** Identifiers the env entries may reference, and how the stack file declares each. */
const REFERENCED_DECLARATIONS: ReadonlyArray<[RegExp, RegExp]> = [
  [/\bserverWorker\b/, /\bconst serverWorker = yield\* server;/],
  [/\bobservabilityBindings\b/, /\bexport const observabilityBindings\b/],
  [/\bturnstileSitekeyBindings\b/, /\bexport const turnstileSitekeyBindings\b/],
];

function toIdentifier(name: string): string {
  return name.replace(/[-_.]+([a-zA-Z0-9])/g, (_, char: string) => char.toUpperCase());
}

function objectKey(name: string): string {
  return /^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Plans adding a generated Astro app to the project's Alchemy stack, next to the
 * project's own web Worker. Astro has no build of its own here: Alchemy builds it
 * with its Cloudflare adapter, so an app outside alchemy.run.ts cannot deploy.
 *
 * Returns a renderer taking the app's dev port, or undefined when the file is not
 * one this can edit safely (another deploy target, a self-hosted web app, edited
 * by hand, or the name already in use). Callers then tell the user to add it.
 */
export function planAstroAlchemyApp(
  source: string,
  config: ProjectConfig,
  app: string,
): ((port: number | undefined) => string) | undefined {
  if (config.webDeploy !== "cloudflare" || !config.frontend.includes("astro")) return undefined;
  let plan: ReturnType<typeof createAlchemyDeploymentPlan>;
  try {
    plan = createAlchemyDeploymentPlan(config);
  } catch {
    return undefined;
  }
  if (plan.web.target !== "cloudflare" || plan.web.topology !== "split") return undefined;

  const resourceId = JSON.stringify(app);
  const sessionId = JSON.stringify(`${app}-session`);
  const variable = `${toIdentifier(app)}Web`;
  if (
    source.includes(`(${resourceId}`) ||
    source.includes(`(${sessionId}`) ||
    new RegExp(`\\b${escapeRegExp(variable)}\\b`).test(source)
  ) {
    return undefined;
  }

  // The stack is the file's default export; its result object is the last `return {`.
  if (!/\}\),\s*\);\s*$/.test(source)) return undefined;
  const returns = [...source.matchAll(/^([ \t]*)return \{\n/gm)];
  const stackReturn = returns.at(-1);
  if (stackReturn?.index === undefined || !source.includes("Alchemy.Stack(")) return undefined;
  const indent = stackReturn[1] ?? "";
  const returnStart = stackReturn.index;
  const returnClose = source.indexOf(`\n${indent}};`, returnStart);
  if (returnClose === -1) return undefined;

  // Its own session namespace: the project's Astro site already owns "session".
  const entries = splitCloudflareWebEnvEntries(plan, "astro").map((entry) =>
    entry.replace('Cloudflare.KV.Namespace("session")', `Cloudflare.KV.Namespace(${sessionId})`),
  );
  const body = entries.join("\n");
  for (const [reference, declaration] of REFERENCED_DECLARATIONS) {
    if (reference.test(body) && !declaration.test(source)) return undefined;
  }
  const needsConfigImport = /\bConfig\./.test(body) && !source.includes(CONFIG_IMPORT);
  if (needsConfigImport && !source.includes(EFFECT_IMPORT)) return undefined;

  return (port) => {
    const writer = createAlchemyWriter();
    writeAstro(writer, `const ${variable} = yield*`, entries, { app, port });
    const resource = writer
      .toString()
      .split("\n")
      .map((line) => (line ? `${indent}${line}` : line))
      .join("\n");
    const output = `${indent}  ${objectKey(app)}: ${variable}.url,`;

    let next =
      source.slice(0, returnStart) +
      `${resource}\n` +
      source.slice(returnStart, returnClose) +
      `\n${output}` +
      source.slice(returnClose);
    if (needsConfigImport) next = next.replace(EFFECT_IMPORT, `${CONFIG_IMPORT}\n${EFFECT_IMPORT}`);
    return next;
  };
}
