// Stylelint: strict CSS rules that keep styles on the design tokens.
// Run with `lint:css`; `lint:css --fix` fixes notation, spacing and property order.
// Rules: https://stylelint.io/user-guide/rules
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const toConfigPath = (file) => path.relative(root, file).split(path.sep).join("/");

// The design tokens: the shared UI package's theme, when the project has one
// (see DESIGN.md). Every other stylesheet may only use the tokens it defines.
const TOKEN_FILE = "packages/ui/src/styles/globals.css";

// Tailwind's default theme defines the variables Tailwind itself provides
// (`--spacing`, `--color-neutral-400`, ...). It is looked up in a workspace that
// depends on Tailwind, as isolated installs keep it out of the root node_modules;
// the root does not depend on Tailwind itself.
const TAILWIND_THEME = "tailwindcss/theme.css";

function tailwindTheme() {
  for (const dir of ["packages/ui", "apps/web", "apps/native", "."]) {
    try {
      const require = createRequire(path.join(root, dir, "package.json"));
      return toConfigPath(require.resolve(TAILWIND_THEME));
    } catch {
      // Not installed in this workspace; try the next one.
    }
  }
  return undefined;
}

// Files whose custom properties other stylesheets may use: `var(--name)` must be
// defined in one of them or in the stylesheet itself.
const referenceFiles = [
  existsSync(path.join(root, TOKEN_FILE)) ? TOKEN_FILE : undefined,
  tailwindTheme(),
].filter((file) => file !== undefined);

// Tailwind CSS v4 directives (https://tailwindcss.com/docs/functions-and-directives).
const tailwindAtRules = [
  "apply",
  "config",
  "custom-variant",
  "plugin",
  "reference",
  "slot",
  "source",
  "theme",
  "utility",
  "variant",
];

// Tailwind CSS v4 functions.
const tailwindFunctions = ["--alpha", "--modifier", "--spacing", "--value", "theme"];
const tailwindFunctionPattern = `/(^|[^\\w-])(${tailwindFunctions.join("|")})\\(/`;

// CSS-wide keywords and color keywords that are not design decisions.
const colorKeywords = /^(currentcolor|transparent|inherit|initial|unset|revert|revert-layer)$/i;

/** @type {import("stylelint").Config} */
const config = {
  extends: ["stylelint-config-standard"],
  plugins: ["stylelint-order"],
  ignoreFiles: [
    "**/node_modules/**",
    "**/dist/**",
    "**/build/**",
    "**/coverage/**",
    "**/.next/**",
    "**/.nuxt/**",
    "**/.output/**",
    "**/.svelte-kit/**",
    "**/.astro/**",
    "**/.vercel/**",
    "**/.netlify/**",
    "**/.wrangler/**",
    "**/.alchemy/**",
    "**/.turbo/**",
    "**/.nx/**",
    "**/.expo/**",
    "**/.tanstack/**",
    "**/src-tauri/target/**",
  ],
  reportDescriptionlessDisables: true,
  reportInvalidScopeDisables: true,
  reportNeedlessDisables: true,
  rules: {
    // Tailwind CSS v4.
    "at-rule-no-unknown": [true, { ignoreAtRules: tailwindAtRules }],
    "at-rule-prelude-no-invalid": [true, { ignoreAtRules: tailwindAtRules }],
    "function-no-unknown": [true, { ignoreFunctions: tailwindFunctions }],
    "declaration-property-value-no-unknown": [
      true,
      { ignoreProperties: { "/.+/": [tailwindFunctionPattern] } },
    ],
    "media-query-no-invalid": [true, { ignoreFunctions: ["theme"] }],
    "nesting-selector-no-missing-scoping-root": [
      true,
      { ignoreAtRules: ["custom-variant", "utility", "variant"] },
    ],
    // `@import "tailwindcss"` resolves packages only in string form.
    "import-notation": "string",
    // Kebab-case, plus Tailwind's namespace resets (`--color-*: initial`) and
    // sub-properties (`--text-xl--line-height`).
    "custom-property-pattern": [
      "^(\\*|[a-z][a-z0-9]*(-{1,2}[a-z0-9]+)*(-\\*)?)$",
      { message: (name) => `Expected custom property name "${name}" to be kebab-case` },
    ],
    // shadcn and Tailwind write oklch() lightness and hue as plain numbers.
    "lightness-notation": "number",
    "hue-degree-notation": "number",

    // Design tokens: colors and font families come from custom properties, and
    // every custom property used must be defined.
    "value-type-custom-property-required-list": [["color"], { ignoreValues: [colorKeywords] }],
    "color-named": "never",
    "declaration-property-value-allowed-list": {
      "font-family": [/^var\(/, "inherit"],
    },
    "no-unknown-custom-properties": referenceFiles.length > 0,
    "no-unknown-animations": true,

    // Selectors stay flat and low in specificity, so utilities and component
    // variants can always override them.
    "declaration-no-important": true,
    "selector-max-id": 0,
    "selector-max-compound-selectors": 3,
    "selector-max-specificity": "0,3,1",
    "selector-no-qualifying-type": true,
    "max-nesting-depth": 2,

    // One way to write each value.
    "display-notation": "short",
    "font-weight-notation": "numeric",
    "relative-selector-nesting-notation": "explicit",
    "unit-disallowed-list": ["pt", "pc", "cm", "mm", "in", "q"],

    // Custom properties, then `@apply`, then declarations, then nested rules and
    // at-rules; declarations in alphabetical order.
    "order/order": [
      "custom-properties",
      { type: "at-rule", name: "apply" },
      "declarations",
      "rules",
      "at-rules",
    ],
    "order/properties-alphabetical-order": true,
  },
};

if (referenceFiles.length > 0) config.referenceFiles = referenceFiles;

export default config;
