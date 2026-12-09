import { describe, expect, it } from "bun:test";

import { createVirtual } from "../src/index";
import { collectFiles } from "./setup";

type CreateOptions = Parameters<typeof createVirtual>[0];
type AddonId = NonNullable<CreateOptions["addons"]>[number];

const baseConfig = {
  projectName: "cloudflare-addon",
  webDeploy: "none",
  serverDeploy: "cloudflare",
  backend: "hono",
  runtime: "workers",
  database: "none",
  orm: "none",
  auth: "none",
  payments: "none",
  api: "orpc",
  frontend: ["none"],
  addons: ["none"],
  examples: ["none"],
  dbSetup: "none",
  install: false,
  git: false,
  packageManager: "bun",
} satisfies CreateOptions;

async function generate(overrides: Partial<CreateOptions>) {
  const result = await createVirtual({ ...baseConfig, ...overrides });
  if (result.isErr()) throw result.error;
  return collectFiles(result.value.root, result.value.root.path);
}

async function expectRejected(overrides: Partial<CreateOptions>, message: string) {
  const result = await createVirtual({ ...baseConfig, ...overrides });
  expect(result.isErr()).toBe(true);
  if (result.isErr()) expect(result.error.message).toContain(message);
}

type AddonCase = {
  addon: AddonId;
  declarations: string[];
  binding: string;
  env?: string[];
  appDeps?: string[];
};

const ADDON_CASES: AddonCase[] = [
  {
    addon: "cloudflare-durable-objects",
    declarations: ['Cloudflare.Workers.DurableObject("counter"'],
    binding: "COUNTER: counter,",
  },
  {
    addon: "cloudflare-containers",
    declarations: ['Cloudflare.Containers.Container("app-container"'],
    binding: "CONTAINER: appContainer,",
    appDeps: ["@cloudflare/containers"],
  },
  {
    addon: "cloudflare-sandboxes",
    declarations: ['Cloudflare.Containers.Container("sandbox"'],
    binding: "SANDBOX: sandbox,",
    appDeps: ["@cloudflare/sandbox"],
  },
  {
    addon: "cloudflare-r2",
    declarations: ['Cloudflare.R2.Bucket("r2-bucket"'],
    binding: "R2_BUCKET: r2Bucket,",
  },
  {
    addon: "cloudflare-kv",
    declarations: ['Cloudflare.KV.Namespace("kv-namespace"'],
    binding: "KV_NAMESPACE: kvNamespace,",
  },
  {
    addon: "cloudflare-queues",
    declarations: [
      'Cloudflare.Queues.Queue("job-queue"',
      'Cloudflare.Queues.Consumer("job-queue-consumer"',
    ],
    binding: "JOB_QUEUE: jobQueue,",
  },
  {
    addon: "cloudflare-workers-ai",
    declarations: [],
    binding: "AI: Cloudflare.Workers.AI(),",
    appDeps: ["ai", "workers-ai-provider"],
  },
  {
    addon: "cloudflare-ai-search",
    declarations: ['Cloudflare.R2.Bucket("ai-search-source"', 'Cloudflare.AI.Search("ai-search"'],
    binding: "AI_SEARCH: aiSearch,",
  },
  {
    addon: "cloudflare-flagship",
    declarations: [
      'Cloudflare.Flagship.App("feature-flags"',
      'Cloudflare.Flagship.Flag("new-checkout"',
    ],
    binding: "FEATURE_FLAGS: featureFlags,",
  },
  {
    addon: "cloudflare-pipelines",
    declarations: [
      'Cloudflare.Pipelines.Stream("events"',
      'Cloudflare.Pipelines.Sink("events-sink"',
      'Cloudflare.Pipelines.Pipeline("events-pipeline"',
    ],
    binding: "PIPELINES: pipelines,",
  },
  {
    addon: "cloudflare-stream",
    declarations: ['Cloudflare.Stream.LiveInput("stream-live-input"'],
    binding: "STREAM: Cloudflare.Stream.Stream(),",
    env: ["STREAM_LIVE_INPUT_ID: streamLiveInputId,"],
  },
  {
    addon: "cloudflare-realtime-kit",
    declarations: ['Cloudflare.RealtimeKit.App("realtime-kit"'],
    binding: "REALTIME_KIT_APP_ID: realtimeKitAppId,",
  },
];

describe("Cloudflare provider addons", () => {
  for (const testCase of ADDON_CASES) {
    it(`provisions ${testCase.addon} on the server Worker`, async () => {
      const files = await generate({
        projectName: `cf-${testCase.addon}`,
        addons: [testCase.addon],
      });
      const infra = files.get("packages/infra/alchemy.run.ts") ?? "";

      for (const declaration of testCase.declarations) {
        expect(infra).toContain(declaration);
      }
      expect(infra).toContain(testCase.binding);
      expect(infra.match(/import \* as Cloudflare from "@alchemy.run\/cloudflare";/g)).toHaveLength(
        1,
      );

      for (const entry of testCase.env ?? []) {
        expect(infra).toContain(entry);
      }

      if (testCase.addon === "cloudflare-queues") {
        const serverWorkerDeclaration = infra.indexOf("const serverWorker = yield* server;");
        const consumerDeclaration = infra.indexOf(
          'Cloudflare.Queues.Consumer("job-queue-consumer"',
        );
        expect(serverWorkerDeclaration).toBeGreaterThan(-1);
        expect(consumerDeclaration).toBeGreaterThan(serverWorkerDeclaration);
        expect(infra).toContain("scriptName: serverWorker.workerName,");
      }

      if (testCase.appDeps) {
        const serverPackage = JSON.parse(files.get("apps/server/package.json") ?? "{}") as {
          dependencies?: Record<string, string>;
        };
        for (const dependency of testCase.appDeps) {
          expect(serverPackage.dependencies?.[dependency]).toBeDefined();
        }
      }
    });
  }

  it("binds Cloudflare addons to the self-hosted web Worker", async () => {
    const files = await generate({
      projectName: "cf-self-addons",
      frontend: ["next"],
      backend: "self",
      runtime: "none",
      database: "postgres",
      orm: "prisma",
      dbSetup: "neon",
      webDeploy: "cloudflare",
      serverDeploy: "none",
      addons: ["cloudflare-r2", "cloudflare-kv"],
    });
    const infra = files.get("packages/infra/alchemy.run.ts") ?? "";

    expect(infra).toContain("export const web = Cloudflare.");
    expect(infra).toContain("R2_BUCKET: r2Bucket,");
    expect(infra).toContain("KV_NAMESPACE: kvNamespace,");
  });

  it("combines several Cloudflare addons without dropping declarations or bindings", async () => {
    const files = await generate({
      projectName: "cf-combined-addons",
      addons: [
        "cloudflare-r2",
        "cloudflare-kv",
        "cloudflare-queues",
        "cloudflare-workers-ai",
        "cloudflare-ai-search",
        "cloudflare-stream",
      ],
    });
    const infra = files.get("packages/infra/alchemy.run.ts") ?? "";
    const serverPackage = JSON.parse(files.get("apps/server/package.json") ?? "{}") as {
      dependencies?: Record<string, string>;
    };

    for (const binding of [
      "R2_BUCKET: r2Bucket,",
      "KV_NAMESPACE: kvNamespace,",
      "JOB_QUEUE: jobQueue,",
      "AI: Cloudflare.Workers.AI(),",
      "AI_SEARCH: aiSearch,",
      "STREAM: Cloudflare.Stream.Stream(),",
    ]) {
      expect(infra).toContain(binding);
    }
    expect(infra).toContain('Cloudflare.AI.Search("ai-search"');
    expect(infra).toContain('Cloudflare.Queues.Consumer("job-queue-consumer"');
    expect(infra).toContain('Cloudflare.Stream.LiveInput("stream-live-input"');
    expect(infra).toContain("STREAM_LIVE_INPUT_ID: streamLiveInputId,");
    expect(infra.match(/import \* as Cloudflare from "@alchemy.run\/cloudflare";/g)).toHaveLength(
      1,
    );
    expect(serverPackage.dependencies?.["workers-ai-provider"]).toBeDefined();
  });

  it("keeps queues producer-only when the Cloudflare worker is the self-hosted web app", async () => {
    const files = await generate({
      projectName: "cf-self-queues",
      frontend: ["next"],
      backend: "self",
      runtime: "none",
      database: "postgres",
      orm: "prisma",
      dbSetup: "neon",
      webDeploy: "cloudflare",
      serverDeploy: "none",
      addons: ["cloudflare-queues"],
    });
    const infra = files.get("packages/infra/alchemy.run.ts") ?? "";

    expect(infra).toContain('Cloudflare.Queues.Queue("job-queue"');
    expect(infra).toContain("JOB_QUEUE: jobQueue,");
    expect(infra).not.toContain("Cloudflare.Queues.Consumer");
  });

  it("rejects Cloudflare addons when no Cloudflare target is active", async () => {
    await expectRejected(
      {
        projectName: "cf-inactive-addons",
        serverDeploy: "none",
        webDeploy: "none",
        runtime: "bun",
        addons: ["cloudflare-r2", "cloudflare-kv"],
      },
      "requires Cloudflare server deployment",
    );
  });

  it("rejects Cloudflare addons on a web-only Cloudflare deploy in front of a separate server", async () => {
    await expectRejected(
      {
        projectName: "cf-web-only-addons",
        frontend: ["tanstack-router"],
        serverDeploy: "none",
        webDeploy: "cloudflare",
        runtime: "bun",
        addons: ["cloudflare-r2"],
      },
      "requires Cloudflare server deployment",
    );
  });

  it("rejects class-based Cloudflare addons on a self-hosted web Worker", async () => {
    await expectRejected(
      {
        projectName: "cf-self-durable-objects",
        frontend: ["next"],
        backend: "self",
        runtime: "none",
        database: "postgres",
        orm: "prisma",
        dbSetup: "neon",
        webDeploy: "cloudflare",
        serverDeploy: "none",
        addons: ["cloudflare-durable-objects"],
      },
      "requires a Cloudflare server deployment",
    );
  });

  it("emits Cloudflare addon modules into the self-hosted web Worker", async () => {
    const files = await generate({
      projectName: "cf-self-addon-modules",
      frontend: ["next"],
      backend: "self",
      runtime: "none",
      database: "postgres",
      orm: "prisma",
      dbSetup: "neon",
      webDeploy: "cloudflare",
      serverDeploy: "none",
      addons: ["cloudflare-r2"],
    });

    expect(files.get("apps/web/src/cloudflare/r2.ts")).toContain('from "../env.server"');
    expect(files.has("apps/web/src/env.server.ts")).toBe(true);
    expect([...files.keys()].some((path) => path.startsWith("apps/server/"))).toBe(false);
  });
});
