import { describe, expect, test } from "bun:test";

import {
  getProviderAddonIssue,
  getProviderAddonsFor,
  isProviderAddon,
  isProviderAddonAvailable,
  isProviderAddonImplemented,
  PROVIDER_ADDON_META,
  PROVIDER_ADDON_PROVIDER,
  PROVIDER_ADDONS,
  UNIMPLEMENTED_PROVIDER_ADDONS,
} from "../src/provider-addons";

const PROVIDER_ADDON_PROVIDERS = ["cloudflare", "aws", "fly", "railway", "neon", "prisma"] as const;

describe("provider addon registry", () => {
  test("registers every provider addon id exactly once", () => {
    expect(PROVIDER_ADDONS.length).toBe(31);
    expect(new Set(PROVIDER_ADDONS).size).toBe(PROVIDER_ADDONS.length);
  });

  test("provides complete metadata for every provider addon", () => {
    for (const id of PROVIDER_ADDONS) {
      const meta = PROVIDER_ADDON_META[id];
      expect(meta.id).toBe(id);
      expect(meta.iconSlug).toBe(id);
      expect(meta.label.length).toBeGreaterThan(0);
      expect(meta.hint.length).toBeGreaterThan(0);
      expect(PROVIDER_ADDON_PROVIDERS).toContain(meta.provider);
      expect(meta.color).toMatch(/^from-\w+-\d+ to-\w+-\d+$/);
      expect(PROVIDER_ADDON_PROVIDER[id]).toBe(meta.provider);
    }
  });

  test("recognizes provider addons and rejects the other addons", () => {
    for (const id of PROVIDER_ADDONS) {
      expect(isProviderAddon(id)).toBe(true);
    }

    expect(isProviderAddon("turborepo")).toBe(false);
    expect(isProviderAddon("pwa")).toBe(false);
    expect(isProviderAddon("none")).toBe(false);
  });
});

describe("provider addon availability", () => {
  test("gates Cloudflare addons on a Cloudflare web or server target", () => {
    const addon = "cloudflare-r2";

    expect(isProviderAddonAvailable(addon, {})).toBe(false);
    expect(isProviderAddonAvailable(addon, { webDeploy: "cloudflare" })).toBe(true);
    expect(isProviderAddonAvailable(addon, { serverDeploy: "cloudflare" })).toBe(true);
    expect(isProviderAddonAvailable(addon, { webDeploy: "aws" })).toBe(false);
  });

  test("gates AWS addons on an AWS server target", () => {
    const addon = "aws-s3";

    expect(isProviderAddonAvailable(addon, {})).toBe(false);
    expect(isProviderAddonAvailable(addon, { serverDeploy: "aws" })).toBe(true);
    expect(isProviderAddonAvailable(addon, { webDeploy: "aws" })).toBe(false);
  });

  test("gates Neon addons on the Neon server target", () => {
    expect(isProviderAddonAvailable("neon-buckets", { serverDeploy: "neon" })).toBe(true);
    expect(isProviderAddonAvailable("neon-buckets", { serverDeploy: "railway" })).toBe(false);
  });

  test("never offers provider addons the generator has no output for", () => {
    for (const addon of UNIMPLEMENTED_PROVIDER_ADDONS) {
      expect(isProviderAddonImplemented(addon)).toBe(false);
      for (const serverDeploy of ["fly", "railway", "prisma"] as const) {
        expect(isProviderAddonAvailable(addon, { serverDeploy })).toBe(false);
      }
      expect(isProviderAddonAvailable(addon, { dbSetup: "prisma-postgres" })).toBe(false);
      expect(getProviderAddonIssue(addon, { serverDeploy: "fly" })).toContain("not supported yet");
    }
  });

  test("hosts Cloudflare addons only in a Worker that can bind them", () => {
    expect(
      isProviderAddonAvailable("cloudflare-r2", { backend: "self", webDeploy: "cloudflare" }),
    ).toBe(true);
    expect(
      isProviderAddonAvailable("cloudflare-r2", {
        backend: "hono",
        webDeploy: "cloudflare",
        serverDeploy: "docker",
      }),
    ).toBe(false);
    expect(
      getProviderAddonIssue("cloudflare-r2", { backend: "hono", webDeploy: "cloudflare" }),
    ).toContain("requires");
  });

  test("class-based Cloudflare addons need a Cloudflare server deploy", () => {
    for (const addon of [
      "cloudflare-durable-objects",
      "cloudflare-containers",
      "cloudflare-sandboxes",
    ] as const) {
      expect(isProviderAddonAvailable(addon, { backend: "hono", serverDeploy: "cloudflare" })).toBe(
        true,
      );
      expect(isProviderAddonAvailable(addon, { backend: "self", webDeploy: "cloudflare" })).toBe(
        false,
      );
      expect(getProviderAddonIssue(addon, { backend: "self", webDeploy: "cloudflare" })).toContain(
        "requires a Cloudflare server deployment",
      );
    }
    expect(
      isProviderAddonAvailable("cloudflare-kv", { backend: "self", webDeploy: "cloudflare" }),
    ).toBe(true);
  });

  test("collects the addons for a configuration", () => {
    expect(getProviderAddonsFor({})).toEqual([]);
    // A web-only Cloudflare deploy has no server Worker to export Durable Object and
    // container classes from, so the three class-based addons need a server deploy.
    expect(getProviderAddonsFor({ webDeploy: "cloudflare" })).toHaveLength(9);
    expect(getProviderAddonsFor({ webDeploy: "cloudflare" })).not.toContain(
      "cloudflare-durable-objects",
    );
    expect(getProviderAddonsFor({ serverDeploy: "cloudflare" })).toHaveLength(12);
    expect(getProviderAddonsFor({ serverDeploy: "aws" })).toHaveLength(10);
    expect(getProviderAddonsFor({ serverDeploy: "fly" })).toEqual([]);
    expect(getProviderAddonsFor({ serverDeploy: "railway" })).toEqual([]);
    expect(getProviderAddonsFor({ serverDeploy: "neon" })).toHaveLength(2);
    expect(getProviderAddonsFor({ dbSetup: "prisma-postgres" })).toEqual([]);
  });
});
