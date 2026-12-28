import path from "node:path";

import { buildWorkspaceAppConfig, EMBEDDED_TEMPLATES } from "@better-t-stack/template-generator";
import { Result } from "better-result";
import { $ } from "execa";
import fs from "fs-extra";

import { desktopWebFrontends, type PackageManager, type ProjectConfig } from "../../types";
import { addPackageDependency } from "../../utils/add-package-deps";
import { AddonSetupError, UserCancelledError } from "../../utils/errors";
import { shouldSkipExternalCommands } from "../../utils/external-commands";
import { runOptionalStep } from "../../utils/optional-step";
import { setupEslint } from "./eslint-setup";
import { setupEvlog } from "./evlog-setup";
import { setupFumadocs } from "./fumadocs-setup";
import { setupMcp } from "./mcp-setup";
import { setupOxlint } from "./oxlint-setup";
import { setupSkills } from "./skills-setup";
import { setupStarlight } from "./starlight-setup";
import { setupTauri } from "./tauri-setup";
import { setupTui } from "./tui-setup";
import { setupUltracite } from "./ultracite-setup";
import { setupWxt } from "./wxt-setup";

const runSetup = <T>(setupFn: () => Promise<Result<T, AddonSetupError | UserCancelledError>>) =>
  runOptionalStep(setupFn, "Addon setup cancelled.");

const runAddonStep = (addon: string, step: () => Promise<void>) =>
  runOptionalStep(
    () =>
      Result.tryPromise({
        try: async () => step(),
        catch: (e) =>
          new AddonSetupError({
            addon,
            message: `Failed to set up ${addon}: ${e instanceof Error ? e.message : String(e)}`,
            cause: e,
          }),
      }),
    `${addon} setup cancelled.`,
  );

export async function setupAddons(config: ProjectConfig): Promise<void> {
  const { addons, frontend, projectDir } = config;
  const hasWebFrontend = frontend.some((value) =>
    (desktopWebFrontends as readonly string[]).includes(value),
  );

  if (addons.includes("tauri") && hasWebFrontend) {
    await runSetup(() => setupTauri(config));
  }

  const hasUltracite = addons.includes("ultracite");
  const hasBiome = addons.includes("biome");
  const hasHusky = addons.includes("husky");
  const hasLefthook = addons.includes("lefthook");
  const hasOxlint = addons.includes("oxlint");
  const hasEslint = addons.includes("eslint");
  const hasVitePlus = addons.includes("vite-plus");

  if (hasUltracite) {
    const gitHooks: string[] = [];
    if (hasHusky) gitHooks.push("husky");
    if (hasLefthook) gitHooks.push("lefthook");
    await runSetup(() => setupUltracite(config, gitHooks));
  } else {
    // ESLint is intentionally dispatched before Biome/Oxlint so the preferred tools
    // keep ownership of the shared `check` script and git-hook linter slot.
    if (hasEslint) {
      await runSetup(() => setupEslint(projectDir));
    }

    if (hasBiome) {
      await runAddonStep("biome", () => setupBiome(projectDir));
    }

    if (hasOxlint) {
      await runSetup(() => setupOxlint(projectDir, config.packageManager));
    }

    if (hasHusky || hasLefthook) {
      let linter: "biome" | "oxlint" | "eslint" | "vite-plus" | undefined;
      if (hasOxlint) {
        linter = "oxlint";
      } else if (hasBiome) {
        linter = "biome";
      } else if (hasEslint) {
        linter = "eslint";
      } else if (hasVitePlus) {
        linter = "vite-plus";
      }
      if (hasHusky) {
        await runAddonStep("husky", () =>
          setupHusky(projectDir, linter, addons.includes("stylelint")),
        );
      }
      if (hasLefthook) {
        await runAddonStep("lefthook", () => setupLefthook(projectDir));
      }
    }
  }

  if (addons.includes("starlight")) {
    await runSetup(() => setupStarlight(config));
  }

  if (addons.includes("fumadocs")) {
    await runSetup(() => setupFumadocs(config));
  }

  if (addons.includes("opentui")) {
    await runSetup(() => setupTui(config));
  }

  if (addons.includes("wxt")) {
    await runSetup(() => setupWxt(config));
  }

  if (addons.includes("skills")) {
    await runSetup(() => setupSkills(config));
  }

  if (addons.includes("mcp")) {
    await runSetup(() => setupMcp(config));
  }

  if (addons.includes("evlog") || addons.includes("axiom")) {
    await runSetup(() => setupEvlog(config));
    // Extra apps, wired as `generate app` wires them.
    for (const app of config.extraApps ?? []) {
      if (app.kind === "mobile") continue;
      const appConfig = buildWorkspaceAppConfig({
        config,
        ...app,
        existingFiles: new Map(),
        templates: EMBEDDED_TEMPLATES,
      });
      if (!appConfig.addons.some((addon) => addon === "evlog" || addon === "axiom")) continue;
      const target = { dir: `apps/${app.name}`, service: app.name };
      await runSetup(() =>
        setupEvlog(appConfig, app.kind === "backend" ? { server: target } : { web: target }),
      );
    }
  }
}

export async function setupBiome(projectDir: string) {
  await addPackageDependency({
    devDependencies: ["@biomejs/biome"],
    projectDir,
  });

  const packageJsonPath = path.join(projectDir, "package.json");
  if (await fs.pathExists(packageJsonPath)) {
    const packageJson = await fs.readJson(packageJsonPath);

    packageJson.scripts = {
      ...packageJson.scripts,
      check: "biome check --write .",
      "check:ci": "biome ci .",
    };

    await fs.writeJson(packageJsonPath, packageJson, { spaces: 2 });
  }
}

/** Applies Biome's safe fixes once it is installed, so a new project passes `check:ci`. */
export async function runBiomeFix(
  projectDir: string,
  packageManager: PackageManager,
): Promise<Result<void, AddonSetupError>> {
  if (shouldSkipExternalCommands()) return Result.ok(undefined);
  return Result.tryPromise({
    // Exits non-zero while findings it cannot fix remain; that is not a failure here.
    try: async () => {
      await $({ cwd: projectDir, reject: false })`${packageManager} run check`;
    },
    catch: (cause) =>
      new AddonSetupError({ addon: "biome", message: "Could not run Biome's fixes", cause }),
  });
}

/** lint-staged task for the stylelint addon: lint staged stylesheets without rewriting them. */
const STYLELINT_STAGED = { "*.css": "stylelint --allow-empty-input" };

export async function setupHusky(
  projectDir: string,
  linter?: "biome" | "oxlint" | "eslint" | "vite-plus",
  withStylelint = false,
) {
  await addPackageDependency({
    devDependencies: ["husky", "lint-staged"],
    projectDir,
  });

  const packageJsonPath = path.join(projectDir, "package.json");
  if (await fs.pathExists(packageJsonPath)) {
    const packageJson = await fs.readJson(packageJsonPath);

    packageJson.scripts = {
      ...packageJson.scripts,
      prepare: "husky",
    };

    if (linter === "oxlint") {
      packageJson["lint-staged"] = {
        "*": ["oxlint", "oxfmt --write"],
      };
    } else if (linter === "biome") {
      packageJson["lint-staged"] = {
        // lint-staged appends the staged files; a path here would make Biome rewrite others too.
        "*.{js,ts,cjs,mjs,d.cts,d.mts,jsx,tsx,json,jsonc}": [
          "biome check --write --no-errors-on-unmatched",
        ],
      };
    } else if (linter === "eslint") {
      packageJson["lint-staged"] = {
        "*.{js,jsx,ts,tsx,mjs,cjs,mts,cts,json,jsonc,css,scss,md,mdx,yml,yaml,html,vue,svelte,astro}":
          ["eslint --fix", "prettier --write"],
      };
    } else if (linter === "vite-plus") {
      packageJson["lint-staged"] = {
        "*.{js,ts,jsx,tsx,vue,svelte,json,jsonc,css,md}": ["vp check --fix"],
      };
    } else {
      packageJson["lint-staged"] = {
        "**/*.{js,mjs,cjs,jsx,ts,mts,cts,tsx,vue,astro,svelte}": "",
      };
    }
    if (withStylelint) {
      packageJson["lint-staged"] = { ...packageJson["lint-staged"], ...STYLELINT_STAGED };
    }

    await fs.writeJson(packageJsonPath, packageJson, { spaces: 2 });
  }
}

export async function setupLefthook(projectDir: string) {
  await addPackageDependency({
    devDependencies: ["lefthook"],
    projectDir,
  });
  // lefthook.yml is generated by template-generator from templates/addons/lefthook/
}
