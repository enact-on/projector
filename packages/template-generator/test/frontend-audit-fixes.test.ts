import { describe, expect, test } from "bun:test";

import { type ProjectConfig, validateI18nCompatibility } from "@better-t-stack/types";

import { loadTemplates } from "../src/core/template-reader";
import { VirtualFileSystem } from "../src/core/virtual-fs";
import { processI18nDeps } from "../src/processors/i18n-deps";
import { processApiTemplates } from "../src/template-handlers/api";
import { processAuthTemplates } from "../src/template-handlers/auth";
import { processBackendTemplates } from "../src/template-handlers/backend";
import { processBaseTemplate } from "../src/template-handlers/base";
import { processFrontendTemplates } from "../src/template-handlers/frontend";
import { processI18nTemplates } from "../src/template-handlers/i18n";

function baseConfig(overrides: Partial<ProjectConfig> = {}): ProjectConfig {
  return {
    projectName: "demo",
    projectDir: "/tmp/demo",
    relativePath: "demo",
    database: "sqlite",
    orm: "drizzle",
    backend: "hono",
    runtime: "bun",
    frontend: ["tanstack-router"],
    addons: ["turborepo"],
    examples: [],
    auth: "none",
    payments: "none",
    emailRenderer: "none",
    emailDeploy: "none",
    i18n: "none",
    git: true,
    packageManager: "bun",
    install: false,
    dbSetup: "none",
    api: "trpc",
    webDeploy: "none",
    serverDeploy: "none",
    ...overrides,
  };
}

async function generateVfs(config: ProjectConfig): Promise<VirtualFileSystem> {
  const templates = await loadTemplates();
  const vfs = new VirtualFileSystem();
  await processBaseTemplate(vfs, templates, config);
  await processFrontendTemplates(vfs, templates, config);
  await processBackendTemplates(vfs, templates, config);
  await processApiTemplates(vfs, templates, config);
  await processAuthTemplates(vfs, templates, config);
  await processI18nTemplates(vfs, templates, config);
  processI18nDeps(vfs, config);
  return vfs;
}

describe("theme toggle follows the shadcn component base", () => {
  const toggle = async (frontend: ProjectConfig["frontend"][number], base?: string) => {
    const config = baseConfig({ frontend: [frontend] });
    if (base) config.shadcn = { base: base as "baseui" };
    const vfs = await generateVfs(config);
    return vfs.readFile("apps/web/src/components/mode-toggle.tsx") ?? "";
  };

  test("Base UI (default) composes the trigger through `render`", async () => {
    const content = await toggle("tanstack-router");
    expect(content).toContain("render={<Button");
    expect(content).not.toContain("asChild");
  });

  test("Radix wraps the button with `asChild`", async () => {
    for (const frontend of ["next", "react-router", "tanstack-router", "tanstack-start"] as const) {
      const content = await toggle(frontend, "radixui");
      expect(content).toContain("<DropdownMenuTrigger asChild>");
      expect(content).not.toContain("render=");
    }
  });

  test("React Aria nests the button and menu inside the trigger", async () => {
    const content = await toggle("react-router", "react-aria");
    expect(content).toContain("<DropdownMenuTrigger>");
    expect(content).toContain('<DropdownMenu placement="bottom end">');
    expect(content).toContain("onAction=");
    expect(content).not.toContain("DropdownMenuContent");
  });
});

describe("frontend parity fixes", () => {
  test("Nuxt + Convex reads isPending/data/error from useConvexQuery", async () => {
    const vfs = await generateVfs(
      baseConfig({ frontend: ["nuxt"], backend: "convex", api: "none" }),
    );
    const page = vfs.readFile("apps/web/app/pages/index.vue") ?? "";
    expect(page).toContain("isPending: healthPending");
    expect(page).not.toContain("healthCheck === undefined");
  });

  test("native apps export Expo Router's ErrorBoundary", async () => {
    for (const frontend of ["native-bare", "native-uniwind", "native-unistyles"] as const) {
      const vfs = await generateVfs(baseConfig({ frontend: [frontend] }));
      expect(vfs.readFile("apps/native/app/_layout.tsx")).toContain(
        'export { ErrorBoundary } from "expo-router";',
      );
    }
  });

  test("no API means no empty API status card", async () => {
    const vfs = await generateVfs(baseConfig({ api: "none", backend: "hono" }));
    expect(vfs.readFile("apps/web/src/routes/index.tsx")).not.toContain("API Status");
  });

  test("non-React frameworks define the muted-foreground token they use", async () => {
    for (const [frontend, css] of [
      ["svelte", "apps/web/src/app.css"],
      ["solid", "apps/web/src/styles.css"],
      ["astro", "apps/web/src/styles/global.css"],
    ] as const) {
      const vfs = await generateVfs(baseConfig({ frontend: [frontend], api: "orpc" }));
      expect(vfs.readFile(css)).toContain("--color-muted-foreground");
    }
  });

  test("Svelte and Nuxt set a page title", async () => {
    const svelte = await generateVfs(baseConfig({ frontend: ["svelte"], api: "orpc" }));
    expect(svelte.readFile("apps/web/src/routes/+layout.svelte")).toContain("<title>demo</title>");
    const nuxt = await generateVfs(baseConfig({ frontend: ["nuxt"], api: "orpc" }));
    expect(nuxt.readFile("apps/web/nuxt.config.ts")).toContain('title: "demo"');
  });
});

describe("i18n fixes", () => {
  test("the document declares the source locale", async () => {
    const vfs = await generateVfs(
      baseConfig({
        frontend: ["next"],
        i18n: "i18next",
        i18nOptions: { sourceLocale: "fr", locales: ["fr", "en"], translateSkill: false },
      }),
    );
    const layout = vfs.readFile("apps/web/src/app/layout.tsx") ?? "";
    expect(layout).toContain('<html lang="fr"');
    expect(layout).not.toContain('<html lang="en"');
  });

  test("i18next remembers the chosen locale and syncs <html lang>", async () => {
    const vfs = await generateVfs(baseConfig({ frontend: ["react-router"], i18n: "i18next" }));
    const runtime = vfs.readFile("packages/i18n/src/runtime.ts") ?? "";
    expect(runtime).toContain("persistLocale(locale);");
    expect(runtime).toContain("documentElement.lang = locale");
    expect(runtime).toContain('`t("Hello, {{name}}!")`');
  });

  test("i18next seeds the auth email keys when emails are localized", async () => {
    const vfs = await generateVfs(
      baseConfig({ i18n: "i18next", emailRenderer: "react-email", auth: "better-auth" }),
    );
    const catalog = JSON.parse(vfs.readFile("packages/i18n/locales/en/common.json") ?? "{}");
    expect(catalog["Reset your password"]).toBe("Reset your password");
    expect(catalog["This link expires in {{expiresIn}}."]).toBe(
      "This link expires in {{expiresIn}}.",
    );
  });

  test("Paraglide no longer claims OpenTUI and WXT surfaces it does not ship", () => {
    expect(validateI18nCompatibility("paraglide", { addons: ["opentui"] }).isCompatible).toBe(
      false,
    );
    expect(validateI18nCompatibility("paraglide", { addons: ["wxt"] }).isCompatible).toBe(false);
    expect(validateI18nCompatibility("paraglide", { frontend: ["next"] }).isCompatible).toBe(true);
  });
});
