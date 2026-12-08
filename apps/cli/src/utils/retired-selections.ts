import {
  isProviderAddon,
  isProviderAddonAvailable,
  isUnsupportedDeployTarget,
  type Addons,
  type DatabaseSetup,
  type ServerDeploy,
  type ProviderAddonAvailabilityConfig,
  type WebDeploy,
} from "@better-t-stack/types";
import { log } from "@clack/prompts";
import pc from "picocolors";

import { isSilent } from "./context";

const UNSUPPORTED_DB_SETUPS: readonly DatabaseSetup[] = ["fly", "railway"];

interface RetirableSelections extends ProviderAddonAvailabilityConfig {
  addons: Addons[];
  webDeploy: WebDeploy;
  serverDeploy: ServerDeploy;
  dbSetup: DatabaseSetup;
}

/**
 * Older projects may record deploy targets, database setups and provider addons
 * that never generated anything and that new projects now reject. Reading such a
 * project folds them to "none" (dropping the addons) so `add` and `generate` keep
 * working, and reports what was dropped so callers can tell the user.
 */
export interface RetiredSelectionsResult<T> {
  config: T;
  /** Human-readable labels of the selections that were folded away. */
  retired: string[];
}

export function withoutRetiredSelections<T extends RetirableSelections>(
  config: T,
): RetiredSelectionsResult<T> {
  const retired: string[] = [];
  const webDeploy = isUnsupportedDeployTarget(config.webDeploy) ? "none" : config.webDeploy;
  if (webDeploy !== config.webDeploy) retired.push(`webDeploy "${config.webDeploy}"`);
  const serverDeploy = isUnsupportedDeployTarget(config.serverDeploy)
    ? "none"
    : config.serverDeploy;
  if (serverDeploy !== config.serverDeploy) retired.push(`serverDeploy "${config.serverDeploy}"`);
  const dbSetup = UNSUPPORTED_DB_SETUPS.includes(config.dbSetup) ? "none" : config.dbSetup;
  if (dbSetup !== config.dbSetup) retired.push(`dbSetup "${config.dbSetup}"`);

  const next = { ...config, webDeploy, serverDeploy, dbSetup };
  const addons = config.addons.filter(
    (addon) => !isProviderAddon(addon) || isProviderAddonAvailable(addon, next),
  );
  for (const addon of config.addons) {
    if (!addons.includes(addon)) retired.push(`addon "${addon}"`);
  }

  return { config: { ...next, addons }, retired };
}

/** Tells the user which recorded selections were folded away, outside silent mode. */
export function warnRetiredSelections(retired: readonly string[]): void {
  if (retired.length === 0 || isSilent()) return;
  log.warn(
    pc.yellow(
      `bts.jsonc records ${retired.join(", ")}, which this CLI does not generate; treating them as "none".`,
    ),
  );
}
