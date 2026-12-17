/**
 * Choices only a person at a terminal can make. When stdin is not a terminal (an agent, CI,
 * a pipe), a prompt waits for an answer that never comes, so `create` collects instead: each
 * prompt that would open records the flag that answers it and returns its default, the run
 * stops before writing anything, and the error lists every missing flag at once.
 *
 * Prompts can also take their defaults without recording anything: for `--yes` ("these
 * flags, defaults for the rest"), and for the setup steps that run once the files are written
 * when no one can answer, where stopping would leave a half-set-up project.
 */

import { isSilent } from "../utils/context";

/** The flag that answers each step of the create prompts (`gatherConfig`). */
export const CREATE_STEP_FLAGS = {
  frontend: "--frontend (or --apps)",
  backend: "--backend (or --apps)",
  runtime: "--runtime (or --apps)",
  api: "--api",
  database: "--database",
  orm: "--orm",
  dbSetup: "--db-setup",
  auth: "--auth",
  payments: "--payments",
  emails: "--email-renderer",
  addons: "--addons",
  i18n: "--i18n",
  i18nOptions: "--i18n-locales",
  shadcn: "--shadcn-preset",
  webDeploy: "--web-deploy",
  serverDeploy: "--server-deploy",
  emailDeploy: "--email-deploy",
  dbSetupMode: "--manual-db (or --db-setup-options)",
  git: "--git or --no-git",
  packageManager: "--package-manager",
  install: "--install or --no-install",
  portless: "--portless or --no-portless",
} as const;

let missing: Set<string> | undefined;
let currentFlag: string | undefined;
let takeDefaults = false;

/**
 * Runs `fn`, collecting missing choices when `collect` is true, until `fn` calls
 * `takeMissingChoices`. Returns the flags recorded and not yet taken (a run that failed
 * before taking them, for example on a default that does not fit the given flags).
 */
export async function withMissingChoices<T>(
  collect: boolean,
  fn: () => Promise<T>,
): Promise<{ value: T; missingFlags: string[] }> {
  missing = collect ? new Set() : undefined;
  currentFlag = undefined;
  takeDefaults = false;
  try {
    const value = await fn();
    return { value, missingFlags: [...(missing ?? [])] };
  } finally {
    missing = undefined;
    currentFlag = undefined;
    takeDefaults = false;
  }
}

/** Runs `fn` with every prompt taking its default, recording nothing (`--yes`). */
export async function withPromptDefaults<T>(fn: () => Promise<T>): Promise<T> {
  const previous = takeDefaults;
  takeDefaults = true;
  try {
    return await fn();
  } finally {
    takeDefaults = previous;
  }
}

/**
 * Returns the flags recorded so far and stops collecting. Prompts after this point (the setup
 * steps that run while the project is written) take their defaults when `useDefaults` is true
 * (`--yes`) or when no one could answer (the run was collecting); otherwise they open as usual.
 */
export function takeMissingChoices(useDefaults = false): string[] {
  const flags = [...(missing ?? [])];
  takeDefaults = useDefaults || missing !== undefined;
  missing = undefined;
  currentFlag = undefined;
  return flags;
}

/** True when nobody answers prompts: a setup step takes the defaults it takes in silent runs. */
export function setupTakesDefaults(): boolean {
  return isSilent() || takeDefaults;
}

/** Names the flag that answers the prompts that follow. */
export function setMissingChoiceFlag(flag: string | undefined): void {
  currentFlag = flag;
}

/**
 * True when the caller returns the prompt's default instead of opening it: under `--yes`, or
 * when no one can answer, in which case the flag that answers it is recorded first. `flag`
 * overrides the current step's.
 */
export function skipPromptWithoutTerminal(flag?: string): boolean {
  if (takeDefaults) return true;
  if (!missing) return false;
  missing.add(flag ?? currentFlag ?? "an answer to an interactive prompt");
  return true;
}
