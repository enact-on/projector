import { getOrganizationFeatureIssue, type ProjectConfig } from "@better-t-stack/types";

import { messageExpression, translatesByText } from "../../core/message-helpers";
import { processTemplateString } from "../../core/template-processor";
import { translatedMessages } from "../../processors/example-feature";
import type { TemplateData } from "../../template-handlers/utils";
import { dependencyVersionMap } from "../../utils/add-deps";
import { resourceCode, resourceText } from "./code";
import { parseFields, RESERVED_WORDS } from "./fields";
import { resourceNames } from "./names";
import {
  addMessages,
  addNavigationLink,
  addPermissions,
  addRouter,
  addSchemaExport,
  ROLE_ACTIONS,
} from "./wire";

export interface PlanResourceInput {
  config: ProjectConfig;
  /** Singular, such as `invoice` or `line-item`. */
  name: string;
  /** For nouns whose plural is not regular. */
  plural?: string;
  /** `name:type` specs; a name and a description without any. */
  fields?: readonly string[];
  /** The Next.js app that gets the screens: a folder in `apps/`. */
  app?: string;
  /** A project file's content, or undefined when it does not exist. */
  read: (path: string) => string | undefined;
  templates: TemplateData;
}

export interface PlanResourceResult {
  /** New files. */
  files: Map<string, string>;
  /** Project files with the resource added. */
  updates: Map<string, string>;
  /** Changes to make by hand, because a project file no longer has the code to extend. */
  manualSteps: string[];
  /** The list screen's path. */
  route: string;
  /** Whether a package.json changed. */
  needsInstall: boolean;
}

/** Names the generated code imports or declares itself, and Better Auth's tables. */
const TAKEN_NAMES = new Set(
  "account and boolean count database date db desc draft eq ilike index integer invitation member numeric or organization org-role page pg-table row rate-limit session store tenant tenant-table text timestamp two-factor user verification passkey project-config router schema".split(
    " ",
  ),
);
const RESOURCE_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;

const SCHEMA_INDEX = "packages/db/src/schema/index.ts";
const ROUTER_INDEX = "packages/api/src/routers/index.ts";
const PERMISSIONS = "packages/auth/src/permissions.ts";
const API_PACKAGE = "packages/api/package.json";
const FEATURE = "addons/example-feature";

type Manifest = { devDependencies?: Record<string, string> };

export function planResource(input: PlanResourceInput): PlanResourceResult {
  const { config, read, templates, app = "web" } = input;
  const issue = getOrganizationFeatureIssue(config);
  if (issue) throw new Error(`Generating a resource needs ${issue}.`);
  const web = `apps/${app}`;
  if (["ts", "mjs", "js"].every((ext) => read(`${web}/next.config.${ext}`) === undefined)) {
    throw new Error(`${web} is not a Next.js app; resources have screens for Next.js so far.`);
  }

  const names = resourceNames(input.name, input.plural);
  if (!RESOURCE_NAME.test(names.one) || !RESOURCE_NAME.test(names.many)) {
    throw new Error("Name the resource with letters, digits and dashes, such as line-item.");
  }
  if (
    TAKEN_NAMES.has(names.one) ||
    RESERVED_WORDS.has(names.camel) ||
    RESERVED_WORDS.has(names.camelMany)
  ) {
    throw new Error(`"${names.one}" is already used by the code around it; choose another name.`);
  }
  if (names.one === names.many) {
    throw new Error(`Pass a plural that differs from "${names.one}" with --plural.`);
  }

  const fields = parseFields(input.fields ?? []);
  const code = resourceCode(fields, names, config);
  const context = {
    ...config,
    resource: {
      ...names,
      code,
      text: resourceText(names),
      titleLabel: fields.find(({ name }) => name === code.title)!.label,
      // The helper file says more than the config, which older projects may lack it in.
      rls: read("packages/db/src/tenant.ts")?.includes("export function tenantTable") === true,
    },
  };
  const render = (template: string) => {
    const key = `${template}.hbs`;
    const source = templates.get(key);
    if (source === undefined) throw new Error(`Missing template ${key}`);
    return processTemplateString(source, context, key);
  };

  const files = new Map<string, string>();
  const add = (path: string, template: string) => files.set(path, render(`resource/${template}`));
  const components = `${web}/src/components/${names.many}`;
  const pages = `${web}/src/app/${names.many}`;
  const hasChoices = code.choices.length > 0;
  const hasTests = config.addons.includes("vitest");

  if (hasChoices) add(`packages/db/src/${names.one}-options.ts`, "db/options.ts");
  add(`packages/db/src/schema/${names.many}.ts`, "db/schema.ts");
  add(`packages/db/src/queries/${names.many}.ts`, "db/queries.ts");
  add(`packages/api/src/schemas/${names.many}.ts`, "api/schema.ts");
  add(`packages/api/src/routers/${names.many}.ts`, "api/router.ts");
  if (hasTests) add(`packages/api/src/routers/${names.many}.test.ts`, "api/router.test.ts");
  if (hasChoices) add(`${components}/${names.one}-labels.ts`, "web/labels.ts");
  add(`${components}/${names.one}-form.tsx`, "web/form.tsx");
  add(`${components}/${names.one}-list.tsx`, "web/list.tsx");
  add(`${components}/create-${names.one}.tsx`, "web/create.tsx");
  add(`${components}/edit-${names.one}.tsx`, "web/edit.tsx");
  add(`${pages}/page.tsx`, "web/list-page.tsx");
  add(`${pages}/new/page.tsx`, "web/new-page.tsx");
  add(`${pages}/[id]/page.tsx`, "web/edit-page.tsx");

  const taken = [...files.keys()].filter((path) => read(path) !== undefined);
  if (taken.length > 0) throw new Error(`Already in the project: ${taken.join(", ")}`);

  // What the screens and tests share, for projects without the example feature.
  const addIfMissing = (path: string, template: string) => {
    if (read(path) === undefined) files.set(path, render(template));
  };
  const shell = `${web}/src/components/app-shell.tsx`;
  addIfMissing("packages/ui/src/components/table.tsx", `${FEATURE}/ui/src/components/table.tsx`);
  addIfMissing(
    `${web}/src/components/require-organization.tsx`,
    `${FEATURE}/web/next/src/components/require-organization.tsx`,
  );
  addIfMissing(
    `${web}/src/lib/use-required-session.ts`,
    "auth/better-auth/web/react/next-browser-session/src/lib/use-required-session.ts",
  );
  if (read(shell) !== undefined) {
    files.set(`${pages}/layout.tsx`, 'export { default } from "@/components/app-shell";\n');
  }

  const updates = new Map<string, string>();
  const manualSteps: string[] = [];
  const update = (path: string, change: (source: string) => string | undefined, byHand: string) => {
    const source = read(path);
    const changed = source === undefined ? undefined : change(source);
    if (changed === undefined) manualSteps.push(`${path}: ${byHand}`);
    else if (changed !== source) updates.set(path, changed);
  };

  const module = `./${names.many}`;
  const router = `${names.camelMany}Router`;
  update(
    SCHEMA_INDEX,
    (source) => addSchemaExport(source, module),
    `add \`export * from "${module}";\``,
  );
  update(
    ROUTER_INDEX,
    (source) => addRouter(source, { key: names.camelMany, router, module }),
    `import { ${router} } from "${module}" and add \`${names.camelMany}: ${router}\` to appRouter`,
  );
  update(
    PERMISSIONS,
    (source) => addPermissions(source, names.camel),
    `declare \`${names.camel}: ${JSON.stringify(ROLE_ACTIONS.owner)}\` in organizationAc and grant it in organizationRoles`,
  );
  if (read(shell) !== undefined) {
    const label = messageExpression(names.labelMany, config);
    update(
      shell,
      (source) => addNavigationLink(source, { href: `/${names.many}`, label }),
      `link to /${names.many}`,
    );
  }

  let needsInstall = false;
  if (hasTests) {
    addIfMissing("packages/api/test/database.ts", `${FEATURE}/api-test/test/database.ts`);
    update(
      API_PACKAGE,
      (source) => {
        const manifest = JSON.parse(source) as Manifest;
        const dev = { ...manifest.devDependencies };
        const wanted = {
          "@electric-sql/pglite": dependencyVersionMap["@electric-sql/pglite"],
          "drizzle-kit": drizzleKitVersion(read),
        };
        const missing = Object.entries(wanted).filter(([name]) => dev[name] === undefined);
        if (missing.length === 0) return source;
        needsInstall = true;
        const all = Object.entries({ ...dev, ...Object.fromEntries(missing) });
        manifest.devDependencies = Object.fromEntries(all.sort(([a], [b]) => (a < b ? -1 : 1)));
        return `${JSON.stringify(manifest, null, 2)}\n`;
      },
      "add @electric-sql/pglite and drizzle-kit to devDependencies",
    );
  }

  if (translatesByText(config)) {
    const locale = config.i18nOptions?.sourceLocale ?? "en";
    const messages = translatedMessages([...files.values()]);
    update(
      `packages/i18n/locales/${locale}/common.json`,
      (source) => addMessages(source, [...messages, names.labelMany]),
      "add the new screens' messages",
    );
  }

  return { files, updates, manualSteps, route: `/${names.many}`, needsInstall };
}

/** The version packages/db uses, which may be a catalog reference. */
function drizzleKitVersion(read: PlanResourceInput["read"]): string {
  const manifest = read("packages/db/package.json");
  const version = manifest
    ? (JSON.parse(manifest) as Manifest).devDependencies?.["drizzle-kit"]
    : undefined;
  return version ?? dependencyVersionMap["drizzle-kit"];
}
