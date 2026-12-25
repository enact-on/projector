/**
 * @shadcn/lint configuration shared by the Oxlint and Vite+ generators.
 *
 * The plugin only makes sense for React-web frontends that ship the shared
 * `packages/ui` shadcn primitives, so every helper is gated by
 * {@link supportsShadcnLint}.
 */

import { NATIVE_FRONTENDS, type Frontend, type ProjectConfig } from "@better-t-stack/types";

import type { JsonObject, JsonValue } from "../core/json-types";

export const SHADCN_LINT_SUPPORTED_FRONTENDS = [
  "tanstack-router",
  "react-router",
  "tanstack-start",
  "next",
] as const satisfies readonly Frontend[];

/**
 * Glob for the shared shadcn primitives package. Verified against oxlint
 * overrides in this monorepo layout; `**\/components/ui/**` does not match.
 */
export const SHADCN_LINT_COMPONENTS_GLOB = "packages/ui/**";

export const SHADCN_LINT_JS_PLUGINS = ["@shadcn/lint"];

export function supportsShadcnLint(config: ProjectConfig): boolean {
  return config.frontend.some((frontend) =>
    (SHADCN_LINT_SUPPORTED_FRONTENDS as readonly Frontend[]).includes(frontend),
  );
}

/**
 * Appended by @shadcn/lint to every finding so agents fixing a violation are
 * pointed at the project's design contract. Matches the generated DESIGN.md.
 */
export const SHADCN_LINT_NOTE =
  "Design tokens and rules: DESIGN.md (mirrors packages/ui/src/styles/globals.css).";

export function getShadcnLintSettings(config: ProjectConfig) {
  return {
    shadcn: {
      ui: `@${config.projectName}/ui/components`,
      note: SHADCN_LINT_NOTE,
    },
  };
}

export function getShadcnLintRules(): JsonObject {
  return {
    "shadcn/no-arbitrary-values": ["error", { allow: ["layout"] }] satisfies JsonValue,
    "shadcn/no-inline-styles": "error",
    "shadcn/no-raw-colors": "error",
    "shadcn/no-restyle": ["error", { allow: ["layout"] }] satisfies JsonValue,
    "shadcn/no-unknown-classes": "error",
    "shadcn/require-static-classes": "error",
  };
}

export function getShadcnLintOverrides(config: ProjectConfig): JsonValue[] {
  const overrides: JsonValue[] = [
    {
      files: [SHADCN_LINT_COMPONENTS_GLOB],
      rules: {
        "shadcn/no-arbitrary-values": "off",
        "shadcn/no-restyle": "off",
        "shadcn/no-unknown-classes": "off",
        "shadcn/require-static-classes": "off",
      },
    },
  ];
  const off = Object.fromEntries(Object.keys(getShadcnLintRules()).map((rule) => [rule, "off"]));
  // Email clients drop stylesheets, so templates style each element inline.
  if (config.emailRenderer !== undefined && config.emailRenderer !== "none") {
    overrides.push({ files: ["packages/email/**"], rules: off });
  }
  if (config.frontend.some((frontend) => NATIVE_FRONTENDS.includes(frontend))) {
    // React Native styles through style objects, not the web app's shadcn classes and tokens.
    overrides.push({
      files: ["apps/native/**"],
      rules: off,
    });
  }
  return overrides;
}
