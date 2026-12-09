import { describe, expect, it } from "bun:test";

import { splitCreateApps } from "../src/helpers/core/create-apps";

describe("splitCreateApps", () => {
  it("passes input without apps through unchanged", () => {
    const result = splitCreateApps({ frontend: ["next"], backend: "hono" });
    expect(result.isOk() && result.value).toEqual({
      input: { frontend: ["next"], backend: "hono" },
      extraApps: [],
    });
  });

  it("turns apps into the single-app fields and the extra apps", () => {
    const result = splitCreateApps({
      api: "trpc",
      apps: [
        { kind: "frontend", frontend: "next" },
        { kind: "backend", backend: "self" },
        { kind: "backend", name: "api", backend: "hono" },
      ],
    });
    expect(result.isOk() && result.value).toEqual({
      input: { api: "trpc", frontend: ["next"], backend: "self", runtime: "none" },
      extraApps: [{ kind: "backend", name: "api", backend: "hono" }],
    });
  });

  it("rejects apps together with frontend, backend or runtime", () => {
    const result = splitCreateApps({
      runtime: "node",
      apps: [{ kind: "backend", backend: "hono" }],
    });
    expect(result.isErr()).toBe(true);
  });

  it("lists every invalid app", () => {
    const result = splitCreateApps({
      apps: [
        { kind: "frontend", frontend: "next" },
        { kind: "frontend", frontend: "astro" },
      ],
    });
    expect(result.isErr() && result.error.message).toContain(
      "apps[1] (frontend): name it; only the first frontend app gets a default folder",
    );
  });
});

describe("splitCreateApps with a template", () => {
  it("rejects apps together with a template", () => {
    const result = splitCreateApps({
      template: "mern",
      apps: [{ kind: "frontend", frontend: "next" }],
    });
    expect(result.isErr()).toBe(true);
  });
});

describe("validateExtraApps", () => {
  it("explains why a fullstack project cannot take a plain SPA", async () => {
    const { validateExtraApps } = await import("../src/helpers/core/create-apps");
    const result = validateExtraApps({ backend: "self", addons: ["turborepo"] } as never, [
      { kind: "frontend", name: "admin", frontend: "react-router" },
    ]);
    expect(result.isErr() && result.error.message).toContain(
      'in a fullstack project (backend "self")',
    );
  });
});
