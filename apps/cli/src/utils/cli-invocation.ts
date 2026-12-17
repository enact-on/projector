import { projectorCommand } from "@better-t-stack/template-generator";

/** A CLI subcommand as the user runs Projector (from a clone; it is not on npm). */
export function getCliSubcommandCommand(subcommand: string): string {
  return projectorCommand(subcommand);
}
