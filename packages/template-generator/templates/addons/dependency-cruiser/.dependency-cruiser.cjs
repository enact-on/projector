"use strict";

// Dependency rules for every workspace in this monorepo, checked by dependency-cruiser.
// `lint:deps` runs it once per app and package, with that workspace's tsconfig and
// package.json. Docs: https://github.com/sverweij/dependency-cruiser/blob/main/doc/rules-reference.md
//
// Bundled apps (everything in apps/ except the server) may import devDependencies,
// because the bundler inlines them. Servers and packages load theirs from node_modules.
const bundled = process.env.DEPCRUISE_BUNDLED === "1";

// Modules that frameworks generate at dev/build time or provide virtually. They do not
// exist in a fresh checkout, and the framework's own typecheck covers them.
const GENERATED_OR_VIRTUAL = [
  String.raw`(^|/)routeTree\.gen$`, // TanStack Router
  String.raw`(^|/)\+types/`, // React Router typegen
  "/prisma/generated/", // prisma generate
  "/convex/_generated/", // convex dev
  "^virtual:", // Vite plugins
  String.raw`^\$app/|^\$env/|(^|/)\$types$`, // SvelteKit
  "^#|^~/", // Nuxt
  "^astro:", // Astro
];

/** @type {import("dependency-cruiser").IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "no-circular",
      severity: "error",
      comment:
        "Circular imports make module load order fragile and usually mean two modules should be merged or split. Type-only cycles are ignored.",
      from: {},
      to: { circular: true, viaOnly: { dependencyTypesNot: ["type-only"] } },
    },
    {
      name: "not-to-unresolvable",
      severity: "error",
      comment:
        "The import does not resolve: the file is missing, or the package is not installed for this workspace. Add it to this workspace's package.json.",
      from: {},
      to: { couldNotResolve: true, pathNot: GENERATED_OR_VIRTUAL },
    },
    {
      name: "no-non-package-json",
      severity: "error",
      comment:
        "The package resolves through hoisting but is not declared in this workspace's package.json. Add it there.",
      from: {},
      to: { dependencyTypes: ["npm-no-pkg", "npm-unknown"] },
    },
    ...(bundled
      ? []
      : [
          {
            name: "not-to-dev-dep",
            severity: "error",
            comment:
              "Runtime code imports a devDependency, which is missing from production installs. Move it to dependencies, or use `import type`.",
            from: { pathNot: String.raw`\.(test|spec)\.[cm]?[jt]sx?$|^(test|tests|e2e)/` },
            to: {
              dependencyTypes: ["npm-dev"],
              dependencyTypesNot: ["type-only"],
              pathNot: "node_modules/@types/",
            },
          },
        ]),
    {
      name: "no-duplicate-dep-types",
      severity: "warn",
      comment: "The package is listed in more than one dependency section of package.json.",
      from: {},
      to: { moreThanOneDependencyType: true, dependencyTypesNot: ["type-only", "npm-peer"] },
    },
  ],
  options: {
    // Sibling workspaces get their own run, so imports of them are recorded but not followed.
    doNotFollow: { path: ["node_modules", String.raw`^\.\./\.\./(apps|packages)/`] },
    tsPreCompilationDeps: true,
    combinedDependencies: false,
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "node", "default", "types"],
      mainFields: ["module", "main", "types", "typings"],
      extensions: [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".json"],
    },
  },
};
