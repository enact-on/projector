import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import type { ProjectConfig } from "@better-t-stack/types";

import { processTemplateString } from "../src/core/template-processor";

/**
 * The committed `0000_init` migration is applied by Alchemy-managed Postgres and
 * MySQL deploys, so it must create every table and column the rendered Prisma
 * schema declares, for every auth addon and payments combination. The templates
 * were generated with `prisma migrate diff --from-empty`; this test keeps the
 * conditionals in step with the schema templates.
 */

const templatesDir = fileURLToPath(new URL("../templates", import.meta.url));
const read = (path: string) => readFileSync(`${templatesDir}/${path}`, "utf8");

type Db = "postgres" | "mysql";

function render(path: string, config: ProjectConfig): string {
  return processTemplateString(read(path), config, path);
}

function config(db: Db, addons: string[], payments: string): ProjectConfig {
  return {
    projectName: "demo",
    projectDir: "/tmp/demo",
    relativePath: "demo",
    database: db,
    orm: "prisma",
    backend: "hono",
    runtime: "node",
    frontend: ["tanstack-router"],
    addons,
    examples: ["todo"],
    auth: "better-auth",
    payments,
    emailRenderer: "none",
    emailDeploy: "none",
    i18n: "none",
    git: false,
    packageManager: "bun",
    install: false,
    dbSetup: "none",
    api: "orpc",
    webDeploy: "none",
    serverDeploy: "none",
  } as ProjectConfig;
}

const SCALARS = new Set([
  "String",
  "Boolean",
  "Int",
  "BigInt",
  "DateTime",
  "Float",
  "Decimal",
  "Json",
]);

/** `@@map` table name -> scalar column names declared by the schema. */
function schemaTables(schema: string): Map<string, Set<string>> {
  const tables = new Map<string, Set<string>>();
  for (const [, body] of schema.matchAll(/model \w+ \{([\s\S]*?)\n\}/g)) {
    const table = /@@map\("([^"]+)"\)/.exec(body ?? "")?.[1];
    if (!table) continue;
    const columns = new Set<string>();
    for (const line of (body ?? "").split("\n")) {
      const match = /^\s*(\w+)\s+(\w+)(\??)/.exec(line);
      if (match?.[1] && match[2] && SCALARS.has(match[2])) columns.add(match[1]);
    }
    tables.set(table, columns);
  }
  return tables;
}

/** Table name -> column names created by the migration. */
function migrationTables(sql: string): Map<string, Set<string>> {
  const tables = new Map<string, Set<string>>();
  for (const [, table, body] of sql.matchAll(/CREATE TABLE [`"](\w+)[`"] \(([\s\S]*?)\n\)/g)) {
    const columns = new Set<string>();
    for (const line of (body ?? "").split("\n")) {
      const match = /^\s*[`"](\w+)[`"]\s/.exec(line);
      if (match?.[1]) columns.add(match[1]);
    }
    tables.set(table ?? "", columns);
  }
  return tables;
}

const COMBOS: Array<{ addons: string[]; payments: string }> = [
  { addons: [], payments: "none" },
  { addons: ["auth-admin"], payments: "none" },
  { addons: ["auth-organization"], payments: "stripe" },
  { addons: ["auth-two-factor", "auth-passkey"], payments: "polar" },
  {
    addons: ["auth-admin", "auth-two-factor", "auth-organization", "auth-passkey"],
    payments: "stripe",
  },
];

describe("prisma 0000_init migration matches the rendered schema", () => {
  for (const db of ["postgres", "mysql"] as const) {
    for (const combo of COMBOS) {
      test(`${db} addons=[${combo.addons.join(",")}] payments=${combo.payments}`, () => {
        const cfg = config(db, combo.addons, combo.payments);
        const schema =
          render(`auth/better-auth/server/db/prisma/${db}/prisma/schema/auth.prisma.hbs`, cfg) +
          render(`examples/todo/server/prisma/${db}/prisma/schema/todo.prisma.hbs`, cfg);
        const sql = render(`db/prisma/${db}/prisma/migrations/0000_init/migration.sql.hbs`, cfg);

        const expected = schemaTables(schema);
        const actual = migrationTables(sql);

        expect([...actual.keys()].sort()).toEqual([...expected.keys()].sort());
        for (const [table, columns] of expected) {
          expect({ table, columns: [...(actual.get(table) ?? [])].sort() }).toEqual({
            table,
            columns: [...columns].sort(),
          });
        }
        // Every relation in the schema cascades from a foreign key (planetscale aside).
        const relations = [...schema.matchAll(/@relation\(fields: \[(\w+)\]/g)].length;
        expect([...sql.matchAll(/ADD CONSTRAINT/g)].length).toBe(relations);
      });
    }
  }

  test("planetscale skips foreign keys", () => {
    const cfg = {
      ...config("mysql", ["auth-organization"], "none"),
      dbSetup: "planetscale",
    } as ProjectConfig;
    const sql = render("db/prisma/mysql/prisma/migrations/0000_init/migration.sql.hbs", cfg);
    expect(sql).toContain("CREATE TABLE `member`");
    expect(sql).not.toContain("FOREIGN KEY");
  });
});
