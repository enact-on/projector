/**
 * The stylelint addon: `stylelint.config.mjs` (from templates/addons/stylelint) and the
 * root `lint:css` script, which runs Stylelint and, in projects with the shared UI
 * package, DESIGN.md's token check.
 */

export const STYLELINT_CONFIG_FILE = "stylelint.config.mjs";

/** The root script that lints stylesheets. */
export const STYLELINT_SCRIPT = "lint:css";

/** Lints every stylesheet; projects without CSS (backend only) pass. */
export const STYLELINT_COMMAND = 'stylelint "**/*.css" --allow-empty-input';
