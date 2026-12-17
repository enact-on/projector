/**
 * How to run Projector in printed commands. Projector is not published to npm, so
 * `create-better-t-stack@latest` (and `bun create better-t-stack`) install upstream
 * Better-T-Stack, which has none of Projector's features. The README runs the built CLI
 * from a clone; commands use the same form, with the clone's path left for the reader.
 */
export const PROJECTOR_CLI = "node /path/to/projector/apps/cli/dist/cli.mjs";

/** A Projector subcommand as a user runs it, for example `projectorCommand("history")`. */
export function projectorCommand(subcommand: string): string {
  return `${PROJECTOR_CLI} ${subcommand}`;
}
