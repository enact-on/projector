import { describe, expect, it } from "bun:test";

import { withoutRetiredSelections } from "../src/utils/retired-selections";

type Selections = Parameters<typeof withoutRetiredSelections>[0];

describe("withoutRetiredSelections", () => {
  it("keeps supported selections untouched", () => {
    const config = {
      addons: ["turborepo", "cloudflare-kv"] as const,
      backend: "hono" as const,
      webDeploy: "cloudflare" as const,
      serverDeploy: "cloudflare" as const,
      dbSetup: "d1" as const,
    };
    const result = withoutRetiredSelections({ ...config, addons: [...config.addons] });
    expect(result.retired).toEqual([]);
    expect(result.config.addons).toEqual(["turborepo", "cloudflare-kv"]);
    expect(result.config.serverDeploy).toBe("cloudflare");
  });

  it("folds deploy targets and db setups that generate nothing to none", () => {
    const selections: Selections = {
      addons: ["turborepo", "fly-redis"],
      backend: "hono",
      webDeploy: "none",
      serverDeploy: "fly",
      dbSetup: "fly",
    };
    const result = withoutRetiredSelections(selections);
    expect(result.config.serverDeploy).toBe("none");
    expect(result.config.dbSetup).toBe("none");
    expect(result.config.addons).toEqual(["turborepo"]);
    expect(result.retired).toEqual(['serverDeploy "fly"', 'dbSetup "fly"', 'addon "fly-redis"']);
  });

  it("drops provider addons whose platform is no longer selected", () => {
    const selections: Selections = {
      addons: ["biome", "cloudflare-kv"],
      backend: "hono",
      webDeploy: "hetzner",
      serverDeploy: "none",
      dbSetup: "none",
    };
    const result = withoutRetiredSelections(selections);
    expect(result.config.webDeploy).toBe("none");
    expect(result.config.addons).toEqual(["biome"]);
    expect(result.retired).toContain('addon "cloudflare-kv"');
  });
});
