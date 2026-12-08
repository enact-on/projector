// Validates DESIGN.md and checks that its tokens match the theme in
// packages/ui/src/styles/globals.css, which is the source of truth.
// Usage: node scripts/check-design-tokens.mjs
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { lint } from "@google/design.md/linter";

const DESIGN_PATH = resolve(process.cwd(), "DESIGN.md");
const CSS_PATH = resolve(process.cwd(), "packages/ui/src/styles/globals.css");
const COLOR_VALUE = /^(#[0-9a-f]{3,8}|(?:oklch|oklab|lch|lab|rgba?|hsla?|hwb|color)\(.*\))$/i;
const COLOR_TOLERANCE = 1 / 255;

function fail(message) {
  console.error(`design:check: ${message}`);
  process.exit(1);
}

for (const path of [DESIGN_PATH, CSS_PATH]) {
  if (!existsSync(path)) fail(`missing ${path}`);
}

function blockBody(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? "";
}

function declarations(body) {
  const result = new Map();
  for (const [, name, value] of body.matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    result.set(name, value.trim());
  }
  return result;
}

function colors(entries) {
  return Object.fromEntries([...entries].filter(([, value]) => COLOR_VALUE.test(value)));
}

function primaryFontFamily(stack) {
  if (stack === undefined || stack.startsWith("var(")) return undefined;
  return (
    stack
      .split(",")[0]
      ?.trim()
      .replace(/^["']|["']$/g, "") || undefined
  );
}

// 1. DESIGN.md must be valid on its own.
const report = lint(readFileSync(DESIGN_PATH, "utf8"));
const errors = report.findings.filter((finding) => finding.severity === "error");
const contrast = report.findings.filter((finding) => finding.rule === "contrast-ratio");
for (const finding of contrast) {
  console.warn(`warning ${finding.path ?? ""}: ${finding.message}`);
}

// 2. Its tokens must match globals.css. The CSS side is parsed by the same
// linter so both sides are normalized to the same RGBA values.
const css = readFileSync(CSS_PATH, "utf8");
const root = declarations(blockBody(css, ":root"));
const theme = declarations(blockBody(css, "@theme inline"));
const cssLight = colors(root);
// Colors declared straight in a theme block apply in both modes.
for (const [name, value] of [...theme, ...declarations(blockBody(css, "@theme"))]) {
  const token = name.startsWith("color-") ? name.slice("color-".length) : undefined;
  if (token !== undefined && !(token in cssLight) && COLOR_VALUE.test(value)) {
    cssLight[token] = value;
  }
}
const cssDark = colors(declarations(blockBody(css, ".dark")));
const cssSystem = lint(
  `---\n${JSON.stringify({
    name: "globals.css",
    colors: Object.keys(cssDark).length > 0 ? { ...cssLight, dark: cssDark } : cssLight,
  })}\n---\n`,
).designSystem;

const drift = [];
const designColors = report.designSystem.colors;
const cssColors = cssSystem.colors;
const sourceValue = (key) => (key.startsWith("dark.") ? cssDark[key.slice(5)] : cssLight[key]);
const yamlLine = (key) => {
  const name = key.startsWith("dark.") ? `    ${key.slice(5)}` : `  ${key}`;
  return `${name}: ${JSON.stringify(sourceValue(key))}`;
};

for (const [key, expected] of cssColors) {
  const actual = designColors.get(key);
  if (actual === undefined) {
    drift.push(
      `colors.${key} is in globals.css but missing from DESIGN.md. Add:\n${yamlLine(key)}`,
    );
    continue;
  }
  const differs =
    ["r", "g", "b"].some((channel) => Math.abs(actual[channel] - expected[channel]) > 1) ||
    Math.abs(actual.a - expected.a) > COLOR_TOLERANCE;
  if (differs) {
    drift.push(
      `colors.${key} is ${actual.hex} in DESIGN.md but ${expected.hex} in globals.css. Use:\n${yamlLine(key)}`,
    );
  }
}
for (const key of designColors.keys()) {
  if (!cssColors.has(key)) {
    drift.push(
      `colors.${key} is in DESIGN.md but not in globals.css. Add the CSS variable or remove the token.`,
    );
  }
}

const radius = root.get("radius");
const designRadius = report.designSystem.rounded.get("lg");
if (radius !== undefined && designRadius !== undefined) {
  if (
    `${designRadius.value}${designRadius.unit}` !== radius &&
    !(designRadius.value === 0 && Number.parseFloat(radius) === 0)
  ) {
    drift.push(
      `rounded.lg is ${designRadius.value}${designRadius.unit} in DESIGN.md but --radius is ${radius} in globals.css.`,
    );
  }
}

const fonts = [
  ["body", primaryFontFamily(theme.get("font-sans"))],
  ["heading", primaryFontFamily(theme.get("font-heading"))],
];
for (const [token, family] of fonts) {
  const designFamily = report.designSystem.typography.get(token)?.fontFamily;
  if (family !== undefined && designFamily !== undefined && designFamily !== family) {
    drift.push(
      `typography.${token}.fontFamily is "${designFamily}" in DESIGN.md but "${family}" in globals.css.`,
    );
  }
}

for (const finding of errors) {
  console.error(`error ${finding.path ?? ""}: ${finding.message}`);
}
for (const message of drift) {
  console.error(`drift ${message}`);
}
if (errors.length > 0 || drift.length > 0) {
  fail(
    `${errors.length} error(s), ${drift.length} drift issue(s). globals.css is the source of truth.`,
  );
}
console.log(`design:check: DESIGN.md is valid and matches globals.css (${cssColors.size} colors).`);
