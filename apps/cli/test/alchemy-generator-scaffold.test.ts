import { describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";

import type { ProjectConfig } from "@better-t-stack/types";

import { generateAlchemyRun } from "../../../packages/template-generator/src/generators/alchemy/render";

const common = {
  projectDir: "/tmp/alchemy-scaffold",
  relativePath: "alchemy-scaffold",
  database: "postgres",
  backend: "hono",
  runtime: "bun",
  addons: [],
  examples: ["todo"],
  auth: "better-auth",
  payments: "none",
  emailRenderer: "none",
  emailDeploy: "none",
  i18n: "none",
  git: false,
  install: false,
  packageManager: "bun",
  api: "orpc",
} satisfies Partial<ProjectConfig>;

const SCAFFOLD_CONFIGS = {
  "cloudflare-self": {
    ...common,
    projectName: "alchemy-scaffold-cloudflare-self",
    webDeploy: "cloudflare",
    serverDeploy: "none",
    backend: "self",
    runtime: "none",
    orm: "prisma",
    dbSetup: "neon",
    frontend: ["next"],
  },
  "cloudflare-split": {
    ...common,
    projectName: "alchemy-scaffold-cloudflare-split",
    webDeploy: "cloudflare",
    serverDeploy: "cloudflare",
    runtime: "workers",
    orm: "prisma",
    dbSetup: "neon",
    frontend: ["next"],
  },
  "prisma-web": {
    ...common,
    projectName: "alchemy-scaffold-prisma-web",
    webDeploy: "prisma",
    serverDeploy: "none",
    backend: "self",
    runtime: "none",
    orm: "prisma",
    dbSetup: "neon",
    frontend: ["solid"],
  },
  "prisma-server": {
    ...common,
    projectName: "alchemy-scaffold-prisma-server",
    webDeploy: "none",
    serverDeploy: "prisma",
    orm: "prisma",
    dbSetup: "neon",
    frontend: ["none"],
    examples: ["none"],
  },
  "aws-lambda": {
    ...common,
    projectName: "alchemy-scaffold-aws-lambda",
    webDeploy: "none",
    serverDeploy: "aws",
    runtime: "lambda",
    orm: "drizzle",
    dbSetup: "none",
    frontend: ["none"],
    examples: ["none"],
  },
  "aws-fargate": {
    ...common,
    projectName: "alchemy-scaffold-aws-fargate",
    webDeploy: "none",
    serverDeploy: "aws",
    orm: "drizzle",
    dbSetup: "none",
    frontend: ["none"],
    examples: ["none"],
  },
} satisfies Record<string, ProjectConfig>;

const GOLDEN_HASHES = {
  "cloudflare-self": "a0119bd1812543c701747ed99891e88321e80f31fc154ab6ab8ff4ff4f3388f1",
  "cloudflare-self+axiom": "203ed7636bd785310b5716b5ced632ed1dde7abeb7fe5551a16d91a8b3ce247d",
  "cloudflare-split": "bbef736dfe53350f3c0d5061c5b081f38dffea10b6c0229728c5fcc1f399371d",
  "cloudflare-split+axiom": "6261648ac6f2371e7e234ded9b83932601fc719096e4a74581bf36e98216308b",
  "prisma-web": "d9931b98352de410665a84de930026be28212d46b4e23b5160217554c54d2d3e",
  "prisma-web+axiom": "989359d0b3ebe0eb15b247adf777f25bc706c3037f0edc9f2e7d785dd0f6e8d2",
  "prisma-server": "9746ebc4680de0395233fdd1e12eecfe7f0742c4ec3ad54b1b100329729a8a2b",
  "prisma-server+axiom": "d8a373170a818061d2d22c2ea7d98918b6521098049ba23790a0b0885796916d",
  "aws-lambda": "570299713662ec0236b3af8b52f0a80886c30ed48a8679bb34fedd0c60a34ac5",
  "aws-lambda+axiom": "5bd2c220af5bd5ab2b6f4f4e97417cbace4d951cb1d4f91d2ef8ff47ecc15a8c",
  "aws-fargate": "cc20b887b96059e7ee84d038175544d92d1e3b13bc0b3397ea28e856f80dacd0",
  "aws-fargate+axiom": "61cf018e44b00b3df10db324f69030052a886e60fd1a8fe589ae6537e5817317",
};

function renderHash(config: ProjectConfig): string {
  return createHash("sha256").update(generateAlchemyRun(config)).digest("hex");
}

describe("Alchemy generator scaffold", () => {
  it("keeps generated alchemy.run.ts byte-identical for the canonical matrix", () => {
    const rendered = new Map<string, string>();

    for (const [name, config] of Object.entries(SCAFFOLD_CONFIGS)) {
      for (const axiom of [false, true]) {
        const full: ProjectConfig = axiom
          ? { ...config, addons: [...config.addons, "axiom"] }
          : config;
        rendered.set(`${name}${axiom ? "+axiom" : ""}`, renderHash(full));
      }
    }

    expect(rendered).toEqual(new Map(Object.entries(GOLDEN_HASHES)));
  });
});
