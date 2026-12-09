import { describe, expect, it } from "bun:test";

import {
  getClientApps,
  getDefaultUserRole,
  getRlsIssue,
  getRoleApps,
  parseUserRoleNames,
  resolveUserRoles,
  restrictsAppAccess,
  validateAccessConfig,
} from "../src";
import type { ProjectConfig } from "../src";

type AccessConfig = Parameters<typeof validateAccessConfig>[0];

const base: AccessConfig = {
  auth: "better-auth",
  addons: ["auth-admin", "auth-organization"],
  frontend: ["tanstack-router"],
  extraApps: [],
  orm: "drizzle",
  database: "postgres",
  dbSetup: "none",
  api: "trpc",
  userRoles: undefined,
  rls: undefined,
};

const withAdminApp: Pick<ProjectConfig, "frontend" | "extraApps"> = {
  frontend: ["tanstack-router", "native-uniwind"],
  extraApps: [
    { kind: "frontend", name: "admin", frontend: "tanstack-router" },
    { kind: "backend", name: "worker", backend: "hono", runtime: "bun" },
  ] as ProjectConfig["extraApps"],
};

describe("parseUserRoleNames", () => {
  it("trims, lowercases and keeps the order", () => {
    expect(parseUserRoleNames(" Admin, user ,vendor")).toEqual({
      ok: true,
      value: ["admin", "user", "vendor"],
    });
  });

  it("treats an empty answer as no user types", () => {
    expect(parseUserRoleNames(" , ")).toEqual({ ok: true, value: [] });
  });

  it.each([
    ["user, vendor", 'Include "admin"'],
    ["admin", "non-admin"],
    ["admin, user, user", "listed twice"],
    ["admin, sales-rep", "sales-rep"],
  ])("rejects %p", (input, message) => {
    const result = parseUserRoleNames(input);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain(message);
  });
});

describe("client apps and role apps", () => {
  it("names the first web and native frontends, then extra client apps, skipping backends", () => {
    expect(getClientApps(withAdminApp)).toEqual(["web", "native", "admin"]);
    expect(getClientApps({ frontend: ["none"], extraApps: [] })).toEqual([]);
  });

  it("gives admins every app and other roles only theirs", () => {
    expect(getRoleApps({ name: "admin" }, withAdminApp)).toEqual(["web", "native", "admin"]);
    expect(getRoleApps({ name: "user", apps: ["web"] }, withAdminApp)).toEqual(["web"]);
    expect(getRoleApps({ name: "vendor" }, withAdminApp)).toEqual(["web", "native", "admin"]);
  });

  it("restricts app access only when some role misses an app", () => {
    const config = { ...base, ...withAdminApp };
    expect(restrictsAppAccess(config)).toBe(false);
    expect(
      restrictsAppAccess({
        ...config,
        userRoles: [{ name: "admin" }, { name: "user", apps: ["web"] }],
      }),
    ).toBe(true);
    // A single app leaves nothing to restrict.
    expect(
      restrictsAppAccess({
        ...base,
        userRoles: [{ name: "admin" }, { name: "user", apps: ["web"] }],
      }),
    ).toBe(false);
  });
});

describe("resolveUserRoles", () => {
  it("defaults to admin and user with the admin plugin and none without it", () => {
    expect(resolveUserRoles(base).map((role) => role.name)).toEqual(["admin", "user"]);
    expect(resolveUserRoles({ ...base, addons: ["auth-organization"] })).toEqual([]);
  });

  it("makes the first non-admin type the default role", () => {
    expect(getDefaultUserRole([{ name: "admin" }, { name: "customer" }, { name: "vendor" }])).toBe(
      "customer",
    );
  });
});

describe("getRlsIssue", () => {
  it("accepts Drizzle with Postgres, organizations and an API", () => {
    expect(getRlsIssue(base)).toBeUndefined();
  });

  it.each([
    [{ orm: "prisma" }, "Drizzle with Postgres"],
    [{ database: "sqlite" }, "Drizzle with Postgres"],
    [{ addons: ["auth-admin"] }, "auth-organization"],
    [{ dbSetup: "aurora" }, "Aurora"],
    [{ api: "none" }, "tRPC or oRPC"],
  ] as const)("rejects %p", (overrides, message) => {
    expect(getRlsIssue({ ...base, ...overrides } as AccessConfig)).toContain(message);
  });
});

describe("validateAccessConfig", () => {
  it("accepts user types with profile tables and app lists", () => {
    expect(
      validateAccessConfig({
        ...base,
        ...withAdminApp,
        userRoles: [
          { name: "admin" },
          { name: "user", apps: ["web", "native"] },
          { name: "vendor", profileTable: true, apps: ["admin"] },
        ],
        rls: true,
      }),
    ).toEqual([]);
  });

  it("reports each problem", () => {
    const errors = validateAccessConfig({
      ...base,
      addons: [],
      orm: "prisma",
      userRoles: [
        { name: "admin", apps: ["web"] },
        { name: "vendor", profileTable: true, apps: ["mobile"] },
      ],
      rls: true,
    });
    expect(errors).toHaveLength(5);
    expect(errors.join("\n")).toContain("add the auth-admin addon");
    expect(errors.join("\n")).toContain("Drizzle only");
    expect(errors.join("\n")).toContain("leave its apps out");
    expect(errors.join("\n")).toContain('no client app named "mobile"');
    expect(errors.join("\n")).toContain("Row-level security needs Drizzle with Postgres");
  });

  it("needs Better Auth for user types", () => {
    expect(
      validateAccessConfig({
        ...base,
        auth: "none",
        userRoles: [{ name: "admin" }, { name: "user" }],
      }),
    ).toEqual(["User types need Better Auth (--auth better-auth)"]);
  });
});
