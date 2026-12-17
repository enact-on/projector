import path from "node:path";

import { Result } from "better-result";
import { $ } from "execa";
import fs from "fs-extra";
import { applyEdits, modify, parse } from "jsonc-parser";
import pc from "picocolors";

import { type AvailableDependencies, dependencyVersionMap } from "../../constants";
import { setupTakesDefaults } from "../../prompts/missing-choices";
import { navigableMultiselect, navigableSelect } from "../../prompts/navigable";
import { navigableGroup } from "../../prompts/navigable-group";
import type { ProjectConfig } from "../../types";
import { AddonSetupError, UserCancelledError, userCancelled } from "../../utils/errors";
import { shouldSkipExternalCommands } from "../../utils/external-commands";
import { getPackageRunnerPrefix } from "../../utils/package-runner";
import { cliLog, createSpinner } from "../../utils/terminal-output";

type UltraciteOptions = NonNullable<NonNullable<ProjectConfig["addonOptions"]>["ultracite"]>;
type UltraciteLinter = NonNullable<UltraciteOptions["linter"]>;
type UltraciteEditor = NonNullable<UltraciteOptions["editors"]>[number];
type UltraciteAgent = NonNullable<UltraciteOptions["agents"]>[number];
type UltraciteHook = NonNullable<UltraciteOptions["hooks"]>[number];

type UltraciteSetupResult = Result<void, AddonSetupError | UserCancelledError>;
type UltraciteInitArgsInput = {
  packageManager: ProjectConfig["packageManager"];
  linter: UltraciteLinter;
  frameworks: string[];
  editors: UltraciteEditor[];
  agents: UltraciteAgent[];
  hooks: UltraciteHook[];
  gitHooks: string[];
};

const LINTERS = {
  biome: { label: "Biome (Recommended)" },
  oxlint: { label: "Oxlint + Oxfmt" },
} as const;

const EDITORS = {
  vscode: { label: "VS Code" },
  cursor: { label: "Cursor" },
  devin: { label: "Devin Desktop" },
  codebuddy: { label: "CodeBuddy" },
  antigravity: { label: "Antigravity IDE" },
  bob: { label: "IBM Bob" },
  kiro: { label: "Kiro" },
  trae: { label: "Trae" },
  void: { label: "Void" },
  zed: { label: "Zed" },
  universal: { label: "Universal (.vscode/settings.json)" },
} as const;

const AGENTS = {
  universal: { label: "Universal (AGENTS.md — covers all agents)" },
  claude: { label: "Claude Code" },
  replit: { label: "Replit Agent" },
  aider: { label: "Aider" },
  gemini: { label: "Gemini CLI" },
} as const;

const HOOKS = {
  cursor: { label: "Cursor" },
  devin: { label: "Devin Desktop" },
  codebuddy: { label: "CodeBuddy" },
  claude: { label: "Claude Code" },
  codex: { label: "Codex" },
  deepagents: { label: "Deep Agents" },
  copilot: { label: "GitHub Copilot" },
  grok: { label: "Grok Build" },
} as const;

// Pin the preset version so generated lint behavior is reproducible.
// Validate both linter presets against generated projects when bumping.
const ULTRACITE_VERSION = "8.3.2";

const DEFAULT_LINTER: UltraciteLinter = "biome";
const DEFAULT_EDITORS: UltraciteEditor[] = ["vscode"];
const DEFAULT_AGENTS: UltraciteAgent[] = ["universal"];
const DEFAULT_HOOKS: UltraciteHook[] = [];

function getFrameworksFromFrontend(frontend: string[]): string[] {
  // Tags mirror ultracite's own package.json detection (react-router -> remix rules)
  const frameworkMap = new Map<string, string[]>([
    ["tanstack-router", ["react", "tanstack"]],
    ["react-router", ["react", "remix"]],
    ["tanstack-start", ["react", "tanstack"]],
    ["next", ["react", "next"]],
    ["nuxt", ["vue"]],
    ["native-bare", ["react"]],
    ["native-uniwind", ["react"]],
    ["native-unistyles", ["react"]],
    ["svelte", ["svelte"]],
    ["solid", ["solid"]],
    ["astro", ["astro"]],
  ]);

  const frameworks = new Set<string>();

  for (const f of frontend) {
    for (const framework of frameworkMap.get(f) ?? []) {
      frameworks.add(framework);
    }
  }

  return Array.from(frameworks);
}

/** Ultracite presets for tools the project uses besides its frontends. */
const TOOL_PRESETS: ReadonlyArray<readonly [(config: UltraciteStack) => boolean, string]> = [
  [(config) => config.addons.includes("vitest"), "vitest"],
  [(config) => config.addons.includes("playwright"), "playwright"],
  [(config) => config.orm === "drizzle", "drizzle"],
];

type UltraciteStack = Pick<ProjectConfig, "frontend" | "addons" | "orm" | "extraApps">;

/**
 * Ultracite presets for the whole project: every app's frontend (extra apps, such as a Next.js
 * admin app, included), the test runners and the ORM.
 */
export function getUltraciteFrameworks(config: UltraciteStack): string[] {
  const frontends = [
    ...config.frontend,
    ...(config.extraApps ?? []).flatMap((app) => (app.kind === "backend" ? [] : [app.frontend])),
  ];
  const tools = TOOL_PRESETS.filter(([uses]) => uses(config)).map(([, preset]) => preset);
  return [...new Set([...getFrameworksFromFrontend(frontends), ...tools])];
}

export function buildUltraciteInitArgs({
  packageManager,
  linter,
  frameworks,
  editors,
  agents,
  hooks,
  gitHooks,
}: UltraciteInitArgsInput): string[] {
  const ultraciteArgs = ["init", "--pm", packageManager, "--linter", linter];

  if (frameworks.length > 0) {
    ultraciteArgs.push("--frameworks", ...frameworks);
  }

  if (editors.length > 0) {
    ultraciteArgs.push("--editors", ...editors);
  }

  if (agents.length > 0) {
    ultraciteArgs.push("--agents", ...agents);
  }

  if (hooks.length > 0) {
    ultraciteArgs.push("--hooks", ...hooks);
  }

  if (gitHooks.length > 0) {
    ultraciteArgs.push("--integrations", ...gitHooks);
  }

  return [
    ...getPackageRunnerPrefix(packageManager),
    `ultracite@${ULTRACITE_VERSION}`,
    ...ultraciteArgs,
    "--skip-install",
    "--yes",
    "--quiet",
  ];
}

// `husky init` (run by ultracite's husky integration) writes a sample "<pm> test" hook line
async function removeHuskySampleHook(projectDir: string): Promise<void> {
  const hookPath = path.join(projectDir, ".husky", "pre-commit");
  if (!(await fs.pathExists(hookPath))) return;
  const content = await fs.readFile(hookPath, "utf-8");
  const cleaned = content
    .split("\n")
    .filter((line) => !/^(?:npm|pnpm|yarn|bun|deno)(?: run)? test$/.test(line.trim()))
    .join("\n");
  if (cleaned !== content) {
    await fs.writeFile(hookPath, cleaned);
  }
}

/**
 * Packages that addon lint scripts run on: the boundaries addon's `lint:architecture` (ESLint)
 * and the anti-slop addon's `lint:slop` (Oxlint). `ultracite init` uninstalls ESLint and Oxlint
 * when it moves a project to its own linter, so any of these that were in the root package.json
 * before init are put back; the dependency install that follows reinstalls them.
 */
const ARCHITECTURE_LINT_PACKAGES = [
  "eslint",
  "@typescript-eslint/parser",
  "eslint-plugin-boundaries",
  "eslint-import-resolver-typescript",
  "oxlint",
  "@oxlint/plugins",
] as const;

type RootPackageJson = { devDependencies?: Record<string, string> };

export async function readArchitectureLintPackages(projectDir: string) {
  const pkg = (await fs.readJson(path.join(projectDir, "package.json"))) as RootPackageJson;
  return ARCHITECTURE_LINT_PACKAGES.flatMap((name) => {
    const version = pkg.devDependencies?.[name];
    return version ? [[name, version] as const] : [];
  });
}

export async function restoreArchitectureLintPackages(
  projectDir: string,
  packages: Awaited<ReturnType<typeof readArchitectureLintPackages>>,
) {
  if (packages.length === 0) return;
  const pkgPath = path.join(projectDir, "package.json");
  const pkg = (await fs.readJson(pkgPath)) as RootPackageJson;
  const missing = packages.filter(([name]) => !pkg.devDependencies?.[name]);
  if (missing.length === 0) return;
  pkg.devDependencies = { ...pkg.devDependencies, ...Object.fromEntries(missing) };
  await fs.writeJson(pkgPath, pkg, { spaces: 2 });
}

export async function setupUltracite(
  config: ProjectConfig,
  gitHooks: string[],
): Promise<UltraciteSetupResult> {
  if (shouldSkipExternalCommands()) {
    return Result.ok(undefined);
  }

  const { packageManager, projectDir } = config;

  cliLog.info("Setting up Ultracite...");

  const configuredOptions = config.addonOptions?.ultracite;
  let linter = configuredOptions?.linter;
  let editors = configuredOptions?.editors;
  let agents = configuredOptions?.agents;
  let hooks = configuredOptions?.hooks;

  if (!linter || !editors || !agents || !hooks) {
    if (setupTakesDefaults()) {
      linter = linter ?? DEFAULT_LINTER;
      editors = editors ?? [...DEFAULT_EDITORS];
      agents = agents ?? [...DEFAULT_AGENTS];
      hooks = hooks ?? [...DEFAULT_HOOKS];
    } else {
      const results = await navigableGroup<{
        linter: UltraciteLinter;
        editors: UltraciteEditor[];
        agents: UltraciteAgent[];
        hooks: UltraciteHook[];
      }>({
        linter: async () => {
          if (linter !== undefined) return linter;
          return navigableSelect<UltraciteLinter>({
            message: "Which linter do you want to use?",
            options: Object.entries(LINTERS).map(([key, linterOption]) => ({
              value: key as UltraciteLinter,
              label: linterOption.label,
            })),
            initialValue: linter ?? DEFAULT_LINTER,
          });
        },
        editors: async () => {
          if (editors !== undefined) return editors;
          return navigableMultiselect<UltraciteEditor>({
            message: "Which editors do you want to configure (recommended)?",
            required: false,
            options: Object.entries(EDITORS).map(([key, editor]) => ({
              value: key as UltraciteEditor,
              label: editor.label,
            })),
          });
        },
        agents: async () => {
          if (agents !== undefined) return agents;
          return navigableMultiselect<UltraciteAgent>({
            message: "Which agent files do you want to add (optional)?",
            required: false,
            options: Object.entries(AGENTS).map(([key, agent]) => ({
              value: key as UltraciteAgent,
              label: agent.label,
            })),
          });
        },
        hooks: async () => {
          if (hooks !== undefined) return hooks;
          return navigableMultiselect<UltraciteHook>({
            message: "Which agent hooks do you want to enable (optional)?",
            required: false,
            options: Object.entries(HOOKS).map(([key, hook]) => ({
              value: key as UltraciteHook,
              label: hook.label,
            })),
          });
        },
      });

      if (
        results.linter === undefined ||
        results.editors === undefined ||
        results.agents === undefined ||
        results.hooks === undefined
      ) {
        return userCancelled("Operation cancelled");
      }

      linter = results.linter;
      editors = results.editors;
      agents = results.agents;
      hooks = results.hooks;
    }
  }

  const frameworks = getUltraciteFrameworks(config);
  const args = buildUltraciteInitArgs({
    packageManager,
    linter,
    frameworks,
    editors,
    agents,
    hooks,
    gitHooks,
  });

  const s = createSpinner();
  s.start("Running Ultracite init command...");

  const initResult = await Result.tryPromise({
    try: async () => {
      const architectureLint = await readArchitectureLintPackages(projectDir);
      await $({ cwd: projectDir, env: { CI: "true" } })`${args}`;
      await restoreArchitectureLintPackages(projectDir, architectureLint);
    },
    catch: (e) => {
      s.stop(pc.red("Failed to run Ultracite init command"));
      return new AddonSetupError({
        addon: "ultracite",
        message: `Failed to set up Ultracite: ${e instanceof Error ? e.message : String(e)}`,
        cause: e,
      });
    },
  });

  if (initResult.isErr()) {
    cliLog.error(pc.red("Failed to set up Ultracite"));
    return initResult;
  }

  // Ultracite installs its git hook integration (`lefthook`, `husky`) as "latest"; the project
  // pins every dependency the CLI knows a version for.
  await Result.tryPromise({
    try: () => pinLatestDependencies(projectDir),
    catch: (e) => e,
  });

  if (linter === "biome") {
    await Result.tryPromise({
      try: () => adaptBiomeConfigToScaffold(projectDir),
      catch: (e) => e,
    });
  }

  if (gitHooks.includes("husky")) {
    // best-effort: a failed sample-hook cleanup must not fail a successful init
    await Result.tryPromise({
      try: () => removeHuskySampleHook(projectDir),
      catch: (e) => e,
    });
  }

  s.stop("Ultracite setup successfully!");
  return Result.ok(undefined);
}

/** Replaces `"latest"` in the root manifest with the version the CLI pins for that package. */
export async function pinLatestDependencies(projectDir: string): Promise<void> {
  const packageJsonPath = path.join(projectDir, "package.json");
  if (!(await fs.pathExists(packageJsonPath))) return;
  const pkg: Record<string, Record<string, string> | undefined> =
    await fs.readJson(packageJsonPath);
  let changed = false;
  for (const section of ["dependencies", "devDependencies"] as const) {
    const dependencies = pkg[section];
    if (!dependencies) continue;
    for (const [name, version] of Object.entries(dependencies)) {
      const pinned = dependencyVersionMap[name as AvailableDependencies];
      if (version !== "latest" || pinned === undefined) continue;
      dependencies[name] = pinned;
      changed = true;
    }
  }
  if (changed) await fs.writeJson(packageJsonPath, pkg, { spaces: 2 });
}

/**
 * Biome settings for code this CLI scaffolds, on top of Ultracite's presets:
 * - TanStack Form render props and the oRPC/Drizzle module layout need inline JSX
 *   callbacks, namespace imports and re-export modules, which these rules ban;
 * - shadcn components in packages/ui come from the shadcn registry and are kept
 *   as published, so they are not linted;
 * - the anti-slop addon's rules in tools/oxlint/anti-slop are vendored from upstream
 *   and kept as published, so they are neither linted nor formatted;
 * - OneSignal loads its service workers by these exact file names;
 * - test regexes run once, and async mocks implement async interfaces without awaiting.
 */
export const SCAFFOLD_BIOME_SETTINGS = {
  rules: {
    performance: { noJsxPropsBind: "off", noBarrelFile: "off", noNamespaceImport: "off" },
  },
  overrides: [
    {
      includes: ["packages/ui/src/components/**"],
      linter: { enabled: false },
      assist: { enabled: false },
    },
    {
      includes: ["tools/oxlint/anti-slop/**"],
      linter: { enabled: false },
      formatter: { enabled: false },
      assist: { enabled: false },
    },
    {
      includes: ["**/public/OneSignalSDK*.js"],
      linter: { rules: { style: { useFilenamingConvention: "off" } } },
    },
    {
      includes: ["**/test/**", "**/*.test.ts", "**/*.test.tsx", "**/e2e/**"],
      linter: {
        rules: { performance: { useTopLevelRegex: "off" }, suspicious: { useAwait: "off" } },
      },
    },
  ],
} as const;

type BiomeOverride = {
  includes?: readonly string[];
  linter?: object;
  formatter?: object;
  assist?: object;
};

export async function adaptBiomeConfigToScaffold(projectDir: string): Promise<void> {
  const configPath = path.join(projectDir, "biome.jsonc");
  if (!(await fs.pathExists(configPath))) return;
  let content = await fs.readFile(configPath, "utf8");
  type BiomeEdit = typeof SCAFFOLD_BIOME_SETTINGS.rules | BiomeOverride[];
  const current: { overrides?: BiomeOverride[] } = parse(content) ?? {};
  const edit = (jsonPath: string[], value: BiomeEdit) => {
    content = applyEdits(
      content,
      modify(content, jsonPath, value, { formattingOptions: { tabSize: 2, insertSpaces: true } }),
    );
  };
  edit(["linter", "rules"], SCAFFOLD_BIOME_SETTINGS.rules);
  edit(["overrides"], [...(current.overrides ?? []), ...SCAFFOLD_BIOME_SETTINGS.overrides]);
  await fs.writeFile(configPath, content, "utf8");
}

/**
 * Applies Ultracite's safe fixes (sorted keys, attributes, classes and imports)
 * once dependencies are installed, so a new project starts clean.
 */
export async function runUltraciteFix(
  projectDir: string,
  packageManager: ProjectConfig["packageManager"],
): Promise<Result<void, AddonSetupError>> {
  if (shouldSkipExternalCommands()) return Result.ok(undefined);
  const command =
    packageManager === "pnpm"
      ? ["pnpm", "exec", "ultracite", "fix"]
      : packageManager === "bun"
        ? ["bunx", "ultracite", "fix"]
        : ["npx", "ultracite", "fix"];
  return Result.tryPromise({
    // Exits non-zero while findings it cannot fix remain; that is not a failure here.
    try: async () => {
      await $({ cwd: projectDir, reject: false, env: { CI: "true" } })`${command}`;
    },
    catch: (e) =>
      new AddonSetupError({
        addon: "ultracite",
        message: `Could not run ultracite fix: ${e instanceof Error ? e.message : String(e)}`,
        cause: e,
      }),
  });
}
