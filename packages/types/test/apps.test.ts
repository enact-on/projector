import { describe, expect, it } from "bun:test";

import { CreateInputSchema, normalizeApps } from "../src";

describe("normalizeApps", () => {
  it("maps the first app of each kind to the single-app fields", () => {
    const result = normalizeApps([
      { kind: "frontend", frontend: "tanstack-router" },
      { kind: "backend", backend: "hono", runtime: "node" },
      { kind: "mobile", frontend: "native-uniwind" },
    ]);
    expect(result).toEqual({
      ok: true,
      value: {
        frontend: ["tanstack-router", "native-uniwind"],
        backend: "hono",
        runtime: "node",
        extraApps: [],
      },
    });
  });

  it("keeps later apps as named extras that inherit the first backend's runtime", () => {
    const result = normalizeApps([
      { kind: "frontend", frontend: "react-router" },
      { kind: "backend", backend: "express", runtime: "node" },
      { kind: "backend", name: "worker", backend: "fastify" },
      { kind: "backend", name: "edge", backend: "elysia", runtime: "bun" },
      { kind: "frontend", name: "admin", frontend: "next" },
    ]);
    expect(result.ok && result.value.extraApps).toEqual([
      { kind: "backend", name: "worker", backend: "fastify", runtime: "node" },
      { kind: "backend", name: "edge", backend: "elysia", runtime: "bun" },
      { kind: "frontend", name: "admin", frontend: "next" },
    ]);
  });

  it("lets a fullstack web app sit beside a separate backend", () => {
    const result = normalizeApps([
      { kind: "frontend", frontend: "next" },
      { kind: "backend", backend: "self" },
      { kind: "backend", name: "api", backend: "hono" },
    ]);
    expect(result).toEqual({
      ok: true,
      value: {
        frontend: ["next"],
        backend: "self",
        runtime: "none",
        extraApps: [{ kind: "backend", name: "api", backend: "hono" }],
      },
    });
  });

  it("treats a project without backend or frontend apps as none", () => {
    const result = normalizeApps([{ kind: "backend", backend: "hono" }]);
    expect(result.ok && result.value.frontend).toEqual(["none"]);
    const noBackend = normalizeApps([{ kind: "frontend", frontend: "next" }]);
    expect(noBackend.ok && noBackend.value).toMatchObject({ backend: "none", runtime: "none" });
  });

  it("reports every invalid app", () => {
    const result = normalizeApps([
      { kind: "frontend", name: "site", frontend: "next" },
      { kind: "frontend", frontend: "astro" },
      { kind: "mobile", frontend: "svelte" },
      { kind: "backend", backend: "hono" },
      { kind: "backend", name: "convex-app", backend: "convex" },
      { kind: "backend", name: "web", backend: "express" },
    ]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors).toEqual([
      "apps[0] (frontend): the first frontend app is always apps/web",
      "apps[1] (frontend): name it; only the first frontend app gets a default folder",
      'apps[2] (mobile): "svelte" is not a native frontend',
      'apps[4] (backend): "convex" can only be the first backend',
      "apps[5] (backend): apps/web is already taken",
    ]);
  });
});

describe("CreateInputSchema apps", () => {
  it("rejects apps together with the single-app fields", () => {
    const parsed = CreateInputSchema.safeParse({
      apps: [{ kind: "frontend", frontend: "next" }],
      backend: "hono",
    });
    expect(parsed.success).toBe(false);
  });

  it("accepts apps on their own", () => {
    const parsed = CreateInputSchema.safeParse({
      apps: [
        { kind: "frontend", frontend: "next" },
        { kind: "backend", backend: "hono" },
      ],
    });
    expect(parsed.success).toBe(true);
  });
});

describe("normalizeApps edge cases", () => {
  it("rejects an empty list", () => {
    expect(normalizeApps([])).toEqual({ ok: false, errors: ["apps: list at least one app"] });
  });
});
