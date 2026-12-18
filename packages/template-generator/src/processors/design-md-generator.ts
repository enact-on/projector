/**
 * DESIGN.md generator.
 *
 * Every React-web project ships shadcn theme tokens in
 * `packages/ui/src/styles/globals.css`. This processor mirrors those tokens into
 * a root `DESIGN.md` (https://github.com/google-labs-code/design.md) so coding
 * agents get the design contract in one file. `globals.css` stays the source of
 * truth: the DESIGN.md export cannot express shadcn's light/dark variables, so
 * the direction is always CSS -> DESIGN.md, never the reverse.
 *
 * When a lint addon is selected (oxlint or Vite+, which wire @shadcn/lint, or
 * Stylelint), the project also gets `scripts/check-design-tokens.mjs`, which
 * validates DESIGN.md, checks the tokens in globals.css and fails when the two
 * drift apart.
 */

import type { ProjectConfig } from "@better-t-stack/types";

import type { JsonObject } from "../core/json-types";
import type { VirtualFileSystem } from "../core/virtual-fs";
import { isJsonObject, isJsonString } from "../shadcn/types";
import type { TemplateData } from "../template-handlers/utils";
import { addPackageDependency } from "../utils/add-deps";
import { supportsShadcnLint } from "./shadcn-lint-config";
import { STYLELINT_SCRIPT } from "./stylelint-config";

export const DESIGN_MD_PATH = "DESIGN.md";
export const DESIGN_GLOBALS_CSS_PATH = "packages/ui/src/styles/globals.css";
export const DESIGN_CHECK_SCRIPT_PATH = "scripts/check-design-tokens.mjs";
export const DESIGN_CHECK_TEMPLATE_PATH = "design/scripts/check-design-tokens.mjs";
export const DESIGN_CHECK_COMMAND = `node ${DESIGN_CHECK_SCRIPT_PATH}`;

export interface DesignTokens {
  readonly light: ReadonlyMap<string, string>;
  readonly dark: ReadonlyMap<string, string>;
  readonly radius: string | undefined;
  readonly fontSans: string | undefined;
  /** Only set when headings use a different family than body text. */
  readonly fontHeading: string | undefined;
}

interface SurfacePair {
  readonly name: string;
  readonly background: string;
  readonly foreground: string;
}

const COLOR_VALUE = /^(#[0-9a-f]{3,8}|(?:oklch|oklab|lch|lab|rgba?|hsla?|hwb|color)\(.*\))$/i;
const DIMENSION_VALUE = /^-?\d*\.?\d+(px|rem|em)$/;
const UNITLESS_NUMBER = /^-?\d*\.?\d+$/;

function blockBody(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(css);
  return match?.[1] ?? "";
}

function declarations(body: string): Map<string, string> {
  const result = new Map<string, string>();
  for (const match of body.matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    const name = match[1];
    const value = match[2]?.trim();
    if (name !== undefined && value !== undefined) result.set(name, value);
  }
  return result;
}

function colorsOnly(entries: ReadonlyMap<string, string>): Map<string, string> {
  const result = new Map<string, string>();
  for (const [name, value] of entries) {
    if (COLOR_VALUE.test(value)) result.set(name, value);
  }
  return result;
}

/** First family of a CSS font stack, unquoted; undefined for `var(...)` aliases. */
export function primaryFontFamily(stack: string | undefined): string | undefined {
  if (stack === undefined || stack.startsWith("var(")) return undefined;
  const first = stack
    .split(",")[0]
    ?.trim()
    .replace(/^["']|["']$/g, "");
  return first === undefined || first.length === 0 ? undefined : first;
}

function normalizeDimension(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  if (DIMENSION_VALUE.test(value)) return value;
  if (UNITLESS_NUMBER.test(value)) return `${value}px`;
  return undefined;
}

/**
 * Reads shadcn theme tokens from a `globals.css` produced by either the static
 * template or `composeGlobalsCss` (preset path).
 */
export function parseGlobalsCss(css: string): DesignTokens {
  const root = declarations(blockBody(css, ":root"));
  const dark = declarations(blockBody(css, ".dark"));
  const theme = declarations(blockBody(css, "@theme inline"));
  const plainTheme = declarations(blockBody(css, "@theme"));

  const fontSans = primaryFontFamily(theme.get("font-sans"));
  const fontHeading = primaryFontFamily(theme.get("font-heading"));

  // Colors declared straight in a theme block (`--color-brand: oklch(...)`, as
  // @shadcn/lint suggests) apply in both modes; `var(...)` aliases are skipped.
  const light = colorsOnly(root);
  for (const [name, value] of [...theme, ...plainTheme]) {
    const token = name.startsWith("color-") ? name.slice("color-".length) : undefined;
    if (token !== undefined && !light.has(token) && COLOR_VALUE.test(value)) {
      light.set(token, value);
    }
  }

  return {
    light,
    dark: colorsOnly(dark),
    radius: normalizeDimension(root.get("radius")),
    fontSans,
    fontHeading: fontHeading === fontSans ? undefined : fontHeading,
  };
}

/**
 * shadcn uses `text-muted-foreground` for secondary text on the page and card
 * backgrounds, not on `bg-muted` (where the default palette sits just under
 * WCAG AA), so it is paired with `background` for contrast checks.
 */
const FOREGROUND_ON_BACKGROUND = new Set(["muted"]);

function surfacePairs(colors: ReadonlyMap<string, string>): SurfacePair[] {
  const pairs: SurfacePair[] = [];
  if (colors.has("background") && colors.has("foreground")) {
    pairs.push({ name: "background", background: "background", foreground: "foreground" });
  }
  for (const name of colors.keys()) {
    if (name.endsWith("-foreground")) continue;
    if (!colors.has(`${name}-foreground`)) continue;
    const onPage = FOREGROUND_ON_BACKGROUND.has(name) && colors.has("background");
    pairs.push({
      name,
      background: onPage ? "background" : name,
      foreground: `${name}-foreground`,
    });
  }
  return pairs;
}

const yamlString = (value: string): string => JSON.stringify(value);

function renderFrontmatter(projectName: string, tokens: DesignTokens): string[] {
  const lines = [
    "---",
    "version: alpha",
    `name: ${yamlString(projectName)}`,
    `description: ${yamlString(`Design tokens for ${projectName}, mirrored from ${DESIGN_GLOBALS_CSS_PATH}.`)}`,
    "colors:",
  ];
  for (const [name, value] of tokens.light) lines.push(`  ${name}: ${yamlString(value)}`);
  if (tokens.dark.size > 0) {
    lines.push("  dark:");
    for (const [name, value] of tokens.dark) lines.push(`    ${name}: ${yamlString(value)}`);
  }

  if (tokens.fontSans !== undefined || tokens.fontHeading !== undefined) {
    lines.push("typography:");
    if (tokens.fontSans !== undefined) {
      lines.push("  body:", `    fontFamily: ${yamlString(tokens.fontSans)}`);
    }
    if (tokens.fontHeading !== undefined) {
      lines.push("  heading:", `    fontFamily: ${yamlString(tokens.fontHeading)}`);
    }
  }

  if (tokens.radius !== undefined) {
    lines.push("rounded:", `  lg: ${tokens.radius}`);
  }

  const lightPairs = surfacePairs(tokens.light);
  const darkPairs = surfacePairs(tokens.dark);
  if (lightPairs.length > 0 || darkPairs.length > 0) {
    lines.push("components:");
    for (const pair of lightPairs) {
      lines.push(
        `  surface-${pair.name}:`,
        `    backgroundColor: "{colors.${pair.background}}"`,
        `    textColor: "{colors.${pair.foreground}}"`,
      );
    }
    for (const pair of darkPairs) {
      lines.push(
        `  surface-${pair.name}-dark:`,
        `    backgroundColor: "{colors.dark.${pair.background}}"`,
        `    textColor: "{colors.dark.${pair.foreground}}"`,
      );
    }
  }

  lines.push("---");
  return lines;
}

function renderBody(
  projectName: string,
  tokens: DesignTokens,
  components: readonly string[],
  hasCheck: boolean,
): string[] {
  const pairs = surfacePairs(tokens.light);
  const standalone = [...tokens.light.keys()].filter(
    (name) => !pairs.some((pair) => pair.background === name || pair.foreground === name),
  );

  const lines = [
    "",
    "## Overview",
    "",
    "This file describes the visual system of the project for humans and coding agents.",
    `The tokens above mirror \`${DESIGN_GLOBALS_CSS_PATH}\`, which is the source of truth:`,
    "change a token there first, then update the matching entry here.",
    hasCheck
      ? `Run \`${DESIGN_CHECK_COMMAND}\` to validate this file, check that every color in globals.css has a light and a dark value and a Tailwind utility, and catch drift between the two.`
      : "Keep both files in sync when you change the theme.",
    "",
    "## Colors",
    "",
    "Colors are semantic. Use the Tailwind utility generated from each token",
    "(`bg-<token>`, `text-<token>`, `border-<token>`), never palette classes such as",
    "`bg-blue-500` or arbitrary values such as `bg-[#123456]`. Every color has a light",
    "value and, where it differs, a `dark` value applied under the `.dark` class.",
    "",
  ];

  if (pairs.length > 0) {
    lines.push("Surfaces pair a background with the text color designed to sit on it:", "");
    for (const pair of pairs) {
      lines.push(`- \`bg-${pair.background}\` with \`text-${pair.foreground}\``);
    }
    lines.push("");
  }
  if (standalone.length > 0) {
    lines.push(
      `Standalone tokens: ${standalone.map((name) => `\`${name}\``).join(", ")}.`,
      "Use them for borders, inputs, focus rings, status and charts.",
      "",
    );
  }

  lines.push(
    "## Typography",
    "",
    tokens.fontSans === undefined
      ? "Text uses the default `font-sans` stack."
      : `Body text uses ${tokens.fontSans} through \`font-sans\`.`,
  );
  if (tokens.fontHeading !== undefined) {
    lines.push(`Headings use ${tokens.fontHeading} through \`font-heading\`.`);
  }
  lines.push(
    "Use Tailwind's type scale (`text-sm`, `text-lg`, ...) rather than arbitrary sizes.",
    "",
    "## Layout",
    "",
    "Use Tailwind's spacing scale (`p-4`, `gap-6`, ...) for padding, margins and gaps.",
    "Avoid arbitrary values such as `p-[13px]`.",
    "",
    "## Shapes",
    "",
    tokens.radius === undefined
      ? "Corners use the shadcn radius scale (`rounded-sm` to `rounded-4xl`)."
      : `The base radius is ${tokens.radius} (\`rounded-lg\`); \`rounded-sm\` to \`rounded-4xl\` derive from it.`,
    "",
    "## Components",
    "",
    "Shared primitives live in `packages/ui/src/components` and are imported from",
    `\`@${projectName}/ui/components/<name>\`. Prefer a component's variants and sizes over`,
    "restyling it with `className`; add a variant in the component file when the",
    "design needs a new treatment.",
  );
  if (components.length > 0) {
    lines.push("", `Available: ${components.map((name) => `\`${name}\``).join(", ")}.`);
  }
  lines.push(
    "",
    "## Do's and Don'ts",
    "",
    "- Do use semantic color tokens and component variants.",
    "- Do add new tokens to globals.css (and here) instead of hardcoding values.",
    "- Don't use raw palette colors, arbitrary values, inline styles or dynamic class strings.",
    "- Don't override a component's spacing, size or shape from the outside; use margin or layout utilities around it.",
    "",
  );
  return lines;
}

function listUiComponents(vfs: VirtualFileSystem): string[] {
  return vfs
    .listDir("packages/ui/src/components")
    .filter((name) => name.endsWith(".tsx"))
    .map((name) => name.slice(0, -".tsx".length))
    .sort((a, b) => a.localeCompare(b));
}

export function renderDesignMd(
  projectName: string,
  tokens: DesignTokens,
  components: readonly string[] = [],
  hasCheck = false,
): string {
  return [
    ...renderFrontmatter(projectName, tokens),
    ...renderBody(projectName, tokens, components, hasCheck),
  ]
    .join("\n")
    .replace(/\n+$/, "\n");
}

/** Lint addons that also run DESIGN.md's token check. */
const DESIGN_LINT_ADDONS = ["oxlint", "vite-plus", "stylelint"] as const;

function hasDesignLint(config: ProjectConfig): boolean {
  return (
    supportsShadcnLint(config) && DESIGN_LINT_ADDONS.some((addon) => config.addons.includes(addon))
  );
}

/** Appends the token check to a script, once. */
function withDesignCheck(command: string): string {
  return command.includes(DESIGN_CHECK_COMMAND) ? command : `${command} && ${DESIGN_CHECK_COMMAND}`;
}

/**
 * Adds `scripts/check-design-tokens.mjs`, its dependency and the `design:check`
 * script, and runs the check from the lint scripts that own it: Vite+'s `check`
 * and the stylelint addon's `lint:css`. Oxlint's `check` is written by the CLI
 * addon setup. Keeps an existing check script, so `add` does not undo edits.
 */
export function installDesignCheck(
  vfs: VirtualFileSystem,
  templates: TemplateData,
  config: ProjectConfig,
): void {
  if (!vfs.exists(DESIGN_CHECK_SCRIPT_PATH)) {
    const script = templates.get(DESIGN_CHECK_TEMPLATE_PATH);
    if (script === undefined) return;
    vfs.writeFile(DESIGN_CHECK_SCRIPT_PATH, script);
  }

  addPackageDependency({
    vfs,
    packagePath: "package.json",
    devDependencies: ["@google/design.md"],
  });

  const pkg = vfs.readJson<JsonObject>("package.json");
  if (pkg === undefined) return;
  const existing = pkg["scripts"];
  const scripts: Record<string, string> = {};
  if (isJsonObject(existing)) {
    for (const [name, command] of Object.entries(existing)) {
      if (isJsonString(command)) scripts[name] = command;
    }
  }
  scripts["design:check"] = DESIGN_CHECK_COMMAND;
  if (config.addons.includes("vite-plus") && scripts.check !== undefined) {
    scripts.check = withDesignCheck(scripts.check);
  }
  if (config.addons.includes("stylelint") && scripts[STYLELINT_SCRIPT] !== undefined) {
    scripts[STYLELINT_SCRIPT] = withDesignCheck(scripts[STYLELINT_SCRIPT]);
  }
  vfs.writeJson("package.json", { ...pkg, scripts });
}

/**
 * Writes DESIGN.md for projects with the shared UI package and, when a lint
 * addon is selected, the token drift check. Runs after the UI package and any
 * shadcn preset have produced the final globals.css.
 */
export function processDesignSystem(
  vfs: VirtualFileSystem,
  templates: TemplateData,
  config: ProjectConfig,
): void {
  const css = vfs.readFile(DESIGN_GLOBALS_CSS_PATH);
  if (css === undefined) return;

  const withCheck = hasDesignLint(config);
  const tokens = parseGlobalsCss(css);
  vfs.writeFile(
    DESIGN_MD_PATH,
    renderDesignMd(config.projectName, tokens, listUiComponents(vfs), withCheck),
  );

  if (withCheck) installDesignCheck(vfs, templates, config);
}
