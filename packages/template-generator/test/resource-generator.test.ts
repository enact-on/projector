import { describe, expect, test } from "bun:test";

import type { ProjectConfig } from "@better-t-stack/types";

import { planResource } from "../src/generators/resource";
import { parseFields } from "../src/generators/resource/fields";
import { resourceNames } from "../src/generators/resource/names";
import {
  addNavigationLink,
  addPermissions,
  addRouter,
  addSchemaExport,
} from "../src/generators/resource/wire";
import { EMBEDDED_TEMPLATES } from "../src/templates.generated";

describe("resource names", () => {
  test("spells a compound name for files, code, the database and people", () => {
    expect(resourceNames("LineItem")).toMatchObject({
      one: "line-item",
      many: "line-items",
      camelMany: "lineItems",
      pascal: "LineItem",
      snake: "line_item",
      labelMany: "Line items",
    });
  });

  test("forms regular plurals, and takes irregular ones", () => {
    const plurals = ["category", "day", "box", "branch", "address"].map(
      (name) => resourceNames(name).many,
    );
    expect(plurals).toEqual(["categories", "days", "boxes", "branches", "addresses"]);
    expect(resourceNames("person", "people").many).toBe("people");
  });
});

describe("resource fields", () => {
  test("reads types, choices and optional fields", () => {
    expect(parseFields(["title:string", "dueDate:date:optional", "status:draft/sent"])).toEqual([
      expect.objectContaining({ name: "title", type: "string", optional: false }),
      expect.objectContaining({ column: "due_date", label: "Due date", optional: true }),
      expect.objectContaining({ type: "enum", values: ["draft", "sent"] }),
    ]);
  });

  const invalid: [name: string, specs: string[], reason: string][] = [
    ["an unknown type", ["title:string", "price:money"], 'unknown type "money"'],
    ["a column every resource has", ["title:string", "createdAt:date"], "already has"],
    ["a reserved word", ["class:string"], "reserved word"],
    ["a field listed twice", ["title:string", "title:text"], "listed twice"],
    ["nothing to show in lists", ["amount:decimal"], "required string field"],
    ["an optional choice", ["title:string", "status:a/b:optional"], "always has a value"],
  ];
  for (const [name, specs, reason] of invalid) {
    test(`refuses ${name}`, () => expect(() => parseFields(specs)).toThrow(reason));
  }
});

describe("adding a resource to project files", () => {
  const router = `import { projectsRouter } from "./projects";
import { publicProcedures } from "./public";

export const appRouter = {
  ...publicProcedures,
  projects: projectsRouter, // keep me
};
`;

  test("mounts the router and keeps the rest of the file", () => {
    const changed = addRouter(router, {
      key: "invoices",
      router: "invoicesRouter",
      module: "./invoices",
    });
    expect(changed).toBe(`import { invoicesRouter } from "./invoices";
import { projectsRouter } from "./projects";
import { publicProcedures } from "./public";

export const appRouter = {
  ...publicProcedures,
  projects: projectsRouter, // keep me
  invoices: invoicesRouter,
};
`);
  });

  test("gives up when the code it extends is gone or already has the resource", () => {
    const projects = { key: "projects", router: "projectsRouter", module: "./projects" };
    expect(addRouter(router, projects)).toBeUndefined();
    expect(addRouter("export const other = {};\n", projects)).toBeUndefined();
    expect(addPermissions("export const roles = {};\n", "invoice")).toBeUndefined();
    expect(addNavigationLink("", { href: "/invoices", label: '"Invoices"' })).toBeUndefined();
  });

  test("grants permissions per role, breaking lines that get too long", () => {
    const changed = addPermissions(
      `export const organizationAc = createAccessControl({
  ...organizationStatements,
  billing: ["view", "manage"],
} as const);

export const organizationRoles = {
  owner: organizationAc.newRole({ ...ownerAc.statements, billing: ["view", "manage"] }),
  admin: organizationAc.newRole({ ...organizationAdminAc.statements }),
  member: organizationAc.newRole({ ...memberAc.statements }),
};
`,
      "invoice",
    );
    expect(changed).toBe(`export const organizationAc = createAccessControl({
  ...organizationStatements,
  billing: ["view", "manage"],
  invoice: ["create", "update", "delete"],
} as const);

export const organizationRoles = {
  owner: organizationAc.newRole({
    ...ownerAc.statements,
    billing: ["view", "manage"],
    invoice: ["create", "update", "delete"],
  }),
  admin: organizationAc.newRole({
    ...organizationAdminAc.statements,
    invoice: ["create", "update", "delete"],
  }),
  member: organizationAc.newRole({ ...memberAc.statements, invoice: ["create", "update"] }),
};
`);
  });

  test("links to the resource before the organization pages", () => {
    const changed = addNavigationLink(
      `import { Building2 } from "lucide-react";

export function AppShell() {
  const links = [
    { href: "/projects", label: "Projects", icon: Building2 },
    { href: "/organization", label: "Organization", icon: Building2 },
  ] as const;
  return links;
}
`,
      { href: "/invoices", label: '"Invoices"' },
    );
    expect(changed).toContain('import { Building2, List } from "lucide-react";');
    expect(changed).toContain(`    { href: "/invoices", label: "Invoices", icon: List },
    { href: "/organization",`);
  });

  test("exports the schema once", () => {
    const once = addSchemaExport('export * from "./auth";\n', "./invoices");
    expect(once).toBe('export * from "./auth";\nexport * from "./invoices";\n');
    expect(addSchemaExport(once, "./invoices")).toBe(once);
  });
});

describe("planResource", () => {
  const config: ProjectConfig = {
    projectName: "acme",
    projectDir: "/tmp/demo",
    relativePath: "demo",
    database: "postgres",
    orm: "drizzle",
    backend: "hono",
    runtime: "bun",
    frontend: ["next"],
    addons: ["auth-organization"],
    auth: "better-auth",
    payments: "none",
    i18n: "none",
    git: true,
    packageManager: "bun",
    install: false,
    dbSetup: "none",
    api: "orpc",
    webDeploy: "none",
    serverDeploy: "none",
  };
  const plan = (
    overrides: Partial<Parameters<typeof planResource>[0]> = {},
    project: Record<string, string> = {},
  ) =>
    planResource({
      config,
      name: "invoice",
      templates: EMBEDDED_TEMPLATES,
      read: (path) => ({ "apps/web/next.config.ts": "", ...project })[path],
      ...overrides,
    });

  test("says what to add by hand to files it cannot change", () => {
    const { files, updates, manualSteps } = plan({}, { "packages/api/src/routers/index.ts": "" });
    expect(files.has("apps/web/src/app/invoices/page.tsx")).toBe(true);
    expect(updates.size).toBe(0);
    expect(manualSteps.join("\n")).toContain("invoices: invoicesRouter");
  });

  test("never writes over a project's file", () => {
    const schema = "packages/db/src/schema/invoices.ts";
    expect(() => plan({}, { [schema]: "" })).toThrow(schema);
    const shared = "apps/web/src/components/require-organization.tsx";
    expect(plan({}, { [shared]: "mine" }).files.has(shared)).toBe(false);
  });

  test("follows the project's row-level security", () => {
    const tenant = { "packages/db/src/tenant.ts": "export function tenantTable() {}" };
    const schema = "packages/db/src/schema/invoices.ts";
    expect(plan({}, tenant).files.get(schema)).toContain("tenantTable(");
    expect(plan().files.get(schema)).toContain("invoice_organization_id_idx");
  });

  test("refuses other stacks and names the generated code uses", () => {
    expect(() => plan({ config: { ...config, api: "trpc" } })).toThrow("oRPC");
    expect(() => plan({ app: "admin" })).toThrow("apps/admin is not a Next.js app");
    expect(() => plan({ name: "user" })).toThrow("already used");
    expect(() => plan({ name: "sheep", plural: "sheep" })).toThrow("--plural");
  });
});
