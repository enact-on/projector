/**
 * Choices only a person at a terminal can make. When stdin is not a terminal (an agent, CI,
 * a pipe), a prompt waits for an answer that never comes, so `create` collects instead: each
 * prompt that would open records the flag that answers it and returns its default, the run
 * stops before writing anything, and the error lists every missing flag at once.
 */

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
  try {
    const value = await fn();
    return { value, missingFlags: [...(missing ?? [])] };
  } finally {
    missing = undefined;
    currentFlag = undefined;
  }
}

/**
 * Returns the flags recorded so far and stops collecting: prompts after this point (the
 * setup steps that run while the project is written) open as usual.
 */
export function takeMissingChoices(): string[] {
  const flags = [...(missing ?? [])];
  missing = undefined;
  currentFlag = undefined;
  return flags;
}

/** Names the flag that answers the prompts that follow. */
export function setMissingChoiceFlag(flag: string | undefined): void {
  currentFlag = flag;
}

/**
 * True when no one can answer a prompt: the flag that answers it is recorded and the caller
 * returns its default instead of opening the prompt. `flag` overrides the current step's.
 */
export function skipPromptWithoutTerminal(flag?: string): boolean {
  if (!missing) return false;
  missing.add(flag ?? currentFlag ?? "an answer to an interactive prompt");
  return true;
}
