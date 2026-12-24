import { PROJECTOR_CLI, projectorCommand } from "@better-t-stack/template-generator";

const CLI_ENTRY = /[\\/]dist[\\/]cli\.mjs$/u;

/**
 * A Projector command with the path of the clone that is running now, so it can be pasted into
 * a terminal. For output only: files that are committed keep the placeholder path.
 */
export function toRunnableCommand(command: string, entry = process.argv[1]): string {
  if (!entry || !CLI_ENTRY.test(entry)) return command;
  return command.replace(PROJECTOR_CLI, () => `node ${entry.includes(" ") ? `"${entry}"` : entry}`);
}

/** A CLI subcommand as the user runs Projector (from a clone; it is not on npm). */
export function getCliSubcommandCommand(subcommand: string): string {
  return toRunnableCommand(projectorCommand(subcommand));
}
