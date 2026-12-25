import { describe, expect, it } from "bun:test";
import { join } from "node:path";

import { validateI18nCompatibility } from "@better-t-stack/types";
import fs from "fs-extra";

import { generateAppHandler } from "../src/helpers/core/generate-handler";
import { GENERATE_APP_BUNDLES } from "./generate-app-bundles";
import { expectSuccess, runCreateTest } from "./test-utils";
import { assertWorkspaceGraph } from "./workspace-graph";

/**
 * `generate app` against projects that use every addon, each bundle with one
 * i18n library. Provider addons are grouped by the deploy target that gates
 * them. Each generated app must leave a consistent workspace: resolvable
 * workspace and catalog deps, its own dev port, the project's i18n library, and
 * no edits outside the app, the shared packages it adds, the root manifests and
 * the API server's allowed origins.
 */

async function snapshot(projectDir: string): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  async function walk(relative: string) {
    for (const entry of await fs.readdir(join(projectDir, relative), { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === ".git") continue;
      const path = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await walk(path);
      else files.set(path, await fs.readFile(join(projectDir, path), "utf8"));
    }
  }
  await walk("");
  return files;
}

/** Web frameworks evlog instruments (the others log through the API server). */
const EVLOG_WEB_FRONTENDS: readonly string[] = [
  "next",
  "nuxt",
  "svelte",
  "tanstack-start",
  "astro",
];

/** Files `generate app` may touch outside the new app and the packages it adds. */
const SHARED_EDITABLE = new Set([
  "AGENTS.md",
  // Lists the new app under extraApps.
  "bts.jsonc",
  "package.json",
  "pnpm-workspace.yaml",
  // Lists the new app's env variables in globalEnv.
  "turbo.json",
  // Adds the new app's local env defaults.
  "scripts/bootstrap.ts",
  "apps/server/.env",
  "apps/server/.env.example",
  "apps/server/.env.schema",
  "apps/server/src/env.runtime.ts",
  "apps/server/src/index.ts",
  "apps/server/server/middleware/cors.ts",
  "packages/auth/src/index.ts",
  // An Astro app joins the Alchemy stack, which builds and deploys it.
  "packages/infra/alchemy.run.ts",
]);

/** Dev port an app's own files pin, read independently of the generator. */
async function devPort(projectDir: string, app: string): Promise<number | undefined> {
  const dir = join(projectDir, "apps", app);
  const pkg = await fs.readJson(join(dir, "package.json"));
  const dev: string = pkg.scripts?.dev ?? "";
  const flag = /(?:--port[= ]|-p )(\d+)/.exec(dev);
  if (flag) return Number(flag[1]);
  for (const config of ["vite.config.ts", "vite.config.js", "astro.config.mjs", "nuxt.config.ts"]) {
    const path = join(dir, config);
    if (!(await fs.pathExists(path))) continue;
    const port = /\bport:\s*(\d+)/.exec(await fs.readFile(path, "utf8"));
    if (port) return Number(port[1]);
  }
  // Backends: a literal listen port, or Bun's PORT from the app's .env.
  const entry = join(dir, "src/index.ts");
  if (await fs.pathExists(entry)) {
    const port =
      /(?:\bport:\s*|\.listen\(\s*|\bconst port = (?:Number\(process\.env\.PORT\) \|\| )?)(\d{4})\b/.exec(
        await fs.readFile(entry, "utf8"),
      );
    if (port) return Number(port[1]);
  }
  const env = join(dir, ".env");
  if (await fs.pathExists(env)) {
    const port = /^PORT=(\d+)/m.exec(await fs.readFile(env, "utf8"));
    if (port) return Number(port[1]);
  }
  return undefined;
}

describe("generate app across addons and i18n libraries", () => {
  for (const bundle of GENERATE_APP_BUNDLES) {
    it(
      bundle.name,
      async () => {
        const seeded = await runCreateTest({ projectName: bundle.name, ...bundle.config });
        expectSuccess(seeded);
        const projectDir = seeded.projectDir;
        const library = bundle.config.i18n;
        if (library === undefined || library === "none") throw new Error("bundle needs i18n");

        const generatedPorts = new Map<string, number>();
        for (const app of bundle.apps) {
          const before = await snapshot(projectDir);
          const result = await generateAppHandler(
            { projectDir, install: false, ...app },
            { silent: true },
          );
          const label = `${bundle.name} → apps/${app.name}`;
          expect(result?.error, label).toBeUndefined();
          expect(result?.success, label).toBe(true);

          // The library's own notes for this surface (the i18n oracle tests cover
          // their content), plus, in Alchemy projects, the note to add the app to infra.
          const compatibility = validateI18nCompatibility(
            library,
            app.kind === "backend" ? { backend: app.backend } : { frontend: [app.frontend] },
          );
          expect(compatibility.isCompatible, `${label}: bundle picks a supported surface`).toBe(
            true,
          );
          const i18nNotes = compatibility.isCompatible ? compatibility.warnings : [];
          const warnings = result?.warnings ?? [];
          expect(warnings, `${label}: i18n notes`).toEqual(expect.arrayContaining(i18nNotes));
          const addedNote = (result?.addedPackages ?? []).join(", ");
          const unexpected = warnings.filter(
            (warning) =>
              !i18nNotes.includes(warning) &&
              !(addedNote && warning.includes(`${addedNote} for apps/${app.name}`)) &&
              !(
                bundle.alchemy &&
                /outside Alchemy dev|is a Workers app|to packages\/infra\/alchemy\.run\.ts: Alchemy builds/.test(
                  warning,
                )
              ) &&
              !(bundle.manualCors && warning.startsWith("Allow http://localhost:")),
          );
          expect(unexpected, `${label}: unexpected warnings`).toEqual([]);

          // Only the app, packages it adds, root manifests and server origins change.
          const after = await snapshot(projectDir);
          const added = (result?.addedPackages ?? []).map((dir: string) => `${dir}/`);
          for (const [path, content] of after) {
            if (before.get(path) === content) continue;
            const allowed =
              path.startsWith(`apps/${app.name}/`) ||
              added.some((dir) => path.startsWith(dir)) ||
              SHARED_EDITABLE.has(path) ||
              // New files in existing packages, never rewrites of the project's own.
              (!before.has(path) && (result?.addedPackageFiles ?? []).includes(path));
            expect(allowed, `${label}: unexpected change to ${path}`).toBe(true);
          }
          for (const path of before.keys()) {
            expect(after.has(path), `${label}: deleted ${path}`).toBe(true);
          }

          await assertWorkspaceGraph(projectDir);

          const pkg = await fs.readJson(join(projectDir, "apps", app.name, "package.json"));
          expect(pkg.name, label).toBe(app.name);
          const deps = { ...pkg.dependencies, ...pkg.devDependencies };
          const scope = (
            await fs.readJson(join(projectDir, "packages/config/package.json"))
          ).name.split("/")[0];
          if (compatibility.isCompatible && app.kind !== "mobile") {
            expect(deps[`${scope}/i18n`], `${label}: inherits i18n`).toBe("workspace:*");
          }

          // evlog/Axiom are wired by a CLI step after the templates; the new app
          // must get it too, under its own service name.
          const logged = bundle.config.addons?.some((a) => a === "evlog" || a === "axiom");
          const evlogSurface =
            app.kind === "backend" ||
            (app.kind === "frontend" && EVLOG_WEB_FRONTENDS.includes(app.frontend));
          if (logged && evlogSurface) {
            const service = `"${bundle.name}-${app.name}"`;
            const appFiles = [...after.keys()].filter((path) =>
              path.startsWith(`apps/${app.name}/`),
            );
            const wired = await Promise.all(
              appFiles.map(async (path) =>
                (await fs.readFile(join(projectDir, path), "utf8")).includes(service),
              ),
            );
            expect(wired.some(Boolean), `${label}: evlog service ${service}`).toBe(true);
          }

          // Every wildcard subpath import (`"./*": "./src/*.ts"`) the app makes of a
          // workspace package resolves to a file in the project.
          const importPattern = new RegExp(
            String.raw`from ["']${scope}/([\w-]+)/([\w./-]+)["']`,
            "g",
          );
          for (const [path, content] of after) {
            if (!path.startsWith(`apps/${app.name}/src/`) || !/\.(tsx?|svelte|vue)$/.test(path)) {
              continue;
            }
            for (const [, pkg, sub] of content.matchAll(importPattern)) {
              const manifest = after.get(`packages/${pkg}/package.json`);
              if (manifest === undefined) continue;
              const exports = JSON.parse(manifest).exports ?? {};
              if (exports[`./${sub}`] !== undefined || exports["./*"] !== "./src/*.ts") continue;
              expect(
                after.has(`packages/${pkg}/src/${sub}.ts`),
                `${label}: ${path} imports ${scope}/${pkg}/${sub}`,
              ).toBe(true);
            }
          }

          if (result?.port !== undefined) generatedPorts.set(app.name, result.port);
        }

        // Every app with a pinned dev port has its own, and none takes the server's.
        const apps = (await fs.readdir(join(projectDir, "apps"))).filter((app) =>
          fs.pathExistsSync(join(projectDir, "apps", app, "package.json")),
        );
        const owners = new Map<number, string>();
        for (const app of apps) {
          const port =
            app === "server" ? 3000 : (generatedPorts.get(app) ?? (await devPort(projectDir, app)));
          if (port === undefined) continue;
          const owner = owners.get(port);
          expect(owner, `${bundle.name}: apps/${app} and apps/${owner} both use ${port}`).toBe(
            undefined,
          );
          owners.set(port, app);
        }
        for (const [app, port] of generatedPorts) {
          expect(await devPort(projectDir, app), `${bundle.name}: apps/${app} pins ${port}`).toBe(
            app === "server" ? undefined : port,
          );
        }

        // Generating several apps allows their origins once, not once per app.
        for (const file of ["apps/server/src/index.ts", "packages/auth/src/index.ts"]) {
          const path = join(projectDir, file);
          if (!(await fs.pathExists(path))) continue;
          for (const line of (await fs.readFile(path, "utf8")).split("\n")) {
            const mentions = line.match(/ADDITIONAL_CORS_ORIGINS \?\?/g)?.length ?? 0;
            expect(mentions, `${bundle.name}: ${file}: ${line.trim()}`).toBeLessThanOrEqual(1);
          }
        }
      },
      120_000,
    );
  }
});
