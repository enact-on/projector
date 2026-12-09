import { describe, expect, it } from "bun:test";

import {
  getAiAgentHost,
  validateAddonCompatibility,
  validateAiAgentDeployCompatibility,
} from "@better-t-stack/types";

import { createVirtual } from "../src/index";
import { collectFiles } from "./setup";
import { expectError, runCreateTest } from "./test-utils";

type CreateOptions = Parameters<typeof createVirtual>[0];

const baseConfig = {
  projectName: "ai-addons-test",
  packageManager: "bun",
  install: false,
  git: false,
  payments: "none",
  examples: ["none"],
  auth: "none",
  api: "none",
  database: "none",
  orm: "none",
  dbSetup: "none",
  webDeploy: "none",
  serverDeploy: "none",
  backend: "self",
  runtime: "none",
} satisfies Partial<CreateOptions>;

async function generate(overrides: Partial<CreateOptions>) {
  const result = await createVirtual({ ...baseConfig, ...overrides } as CreateOptions);
  if (result.isErr()) throw result.error;
  return collectFiles(result.value.root, result.value.root.path);
}

function read(files: Map<string, string>, path: string): string {
  const content = files.get(path);
  if (content === undefined) throw new Error(`Missing ${path}`);
  return content;
}

function deps(files: Map<string, string>, path: string) {
  const pkg = JSON.parse(read(files, path)) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    scripts?: Record<string, string>;
  };
  return {
    dependencies: Object.keys(pkg.dependencies ?? {}),
    devDependencies: Object.keys(pkg.devDependencies ?? {}),
    scripts: pkg.scripts ?? {},
  };
}

describe("AI addon compatibility", () => {
  it("runs Mastra on Hono (Bun or Node.js) or in-process with Next.js", () => {
    expect(
      validateAddonCompatibility("mastra", ["tanstack-router"], "none", "hono", "bun"),
    ).toEqual({ isCompatible: true });
    expect(validateAddonCompatibility("mastra", ["next"], "none", "self", "none")).toEqual({
      isCompatible: true,
    });
    for (const [frontend, backend, runtime] of [
      ["tanstack-start", "self", "none"],
      ["react-router", "express", "node"],
      ["next", "hono", "workers"],
      ["next", "convex", "none"],
    ] as const) {
      expect(
        validateAddonCompatibility("mastra", [frontend], "none", backend, runtime),
      ).toMatchObject({ isCompatible: false });
    }
  });

  it("renders chat UIs only into React web frontends", () => {
    for (const addon of ["assistant-ui", "copilotkit"] as const) {
      expect(validateAddonCompatibility(addon, ["tanstack-start"], "none", "self", "none")).toEqual(
        { isCompatible: true },
      );
      expect(validateAddonCompatibility(addon, ["nuxt"], "none", "hono", "bun")).toMatchObject({
        isCompatible: false,
      });
      expect(validateAddonCompatibility(addon, ["svelte"], "none", "self", "none")).toMatchObject({
        isCompatible: false,
      });
    }
  });

  it("hosts the agent on the Hono server or in the fullstack web app", () => {
    expect(getAiAgentHost({ addons: ["copilotkit"], backend: "hono" })).toBe("server");
    expect(getAiAgentHost({ addons: ["copilotkit"], backend: "self" })).toBe("web");
    expect(getAiAgentHost({ addons: ["sentry"], backend: "self" })).toBe("none");
  });

  it("rejects Cloudflare web deploys with backend self", () => {
    expect(
      validateAiAgentDeployCompatibility({
        addons: ["mastra"],
        backend: "self",
        webDeploy: "cloudflare",
      }),
    ).toMatchObject({ isCompatible: false });
  });

  it("fails project creation for both chat UIs together", async () => {
    const result = await runCreateTest({
      projectName: "ai-both-uis",
      frontend: ["next"],
      backend: "self",
      runtime: "none",
      api: "none",
      database: "none",
      orm: "none",
      addons: ["assistant-ui", "copilotkit"],
    });
    expectError(result, "cannot be used together");
  });

  it("fails project creation for Mastra with TanStack Start fullstack", async () => {
    const result = await runCreateTest({
      projectName: "ai-mastra-start",
      frontend: ["tanstack-start"],
      backend: "self",
      runtime: "none",
      api: "none",
      database: "none",
      orm: "none",
      addons: ["mastra"],
    });
    expectError(result, "The mastra addon requires");
  });
});

describe("AI addon generation", () => {
  it("serves the Mastra agent from Hono and renders assistant-ui", async () => {
    const files = await generate({
      frontend: ["tanstack-router"],
      backend: "hono",
      runtime: "bun",
      addons: ["mastra", "assistant-ui"],
    });

    expect(read(files, "apps/server/src/mastra/index.ts")).toContain("assistantAgent");
    expect(read(files, "apps/server/src/ai/chat.ts")).toContain("handleChatStream");
    const server = read(files, "apps/server/src/index.ts");
    expect(server).toContain('import { handleChat } from "./ai/chat"');
    expect(server).toContain('app.post("/chat"');
    expect(read(files, "apps/server/.env")).toContain("GOOGLE_GENERATIVE_AI_API_KEY=");

    const serverPkg = deps(files, "apps/server/package.json");
    expect(serverPkg.dependencies).toEqual(
      expect.arrayContaining(["@mastra/core", "@mastra/ai-sdk", "ai"]),
    );
    expect(serverPkg.devDependencies).toContain("mastra");
    expect(serverPkg.scripts["mastra:dev"]).toBe("mastra dev");

    const page = read(files, "apps/web/src/routes/assistant.tsx");
    expect(page).toContain('createFileRoute("/assistant")');
    expect(page).toContain("${ENV.VITE_SERVER_URL}/chat");
    expect(read(files, "apps/web/src/components/assistant-thread.tsx")).toContain(
      "AssistantChatTransport",
    );
    expect(deps(files, "apps/web/package.json").dependencies).toEqual(
      expect.arrayContaining(["@assistant-ui/react", "@assistant-ui/ai-sdk"]),
    );
    expect(read(files, "apps/web/src/components/header.tsx")).toContain('to: "/assistant"');
  });

  it("streams Gemini through the AI SDK when Mastra is not selected", async () => {
    const files = await generate({
      frontend: ["tanstack-start"],
      backend: "self",
      addons: ["assistant-ui"],
    });

    const chat = read(files, "apps/web/src/ai/chat.ts");
    expect(chat).toContain("streamText");
    expect(chat).not.toContain("mastra");
    expect(read(files, "apps/web/src/routes/api/chat.ts")).toContain(
      'createFileRoute("/api/chat")',
    );
    expect(read(files, "apps/web/src/routes/assistant.tsx")).toContain('api={"/api/chat"}');
    expect([...files.keys()].some((path) => path.includes("/mastra/"))).toBe(false);
    expect(deps(files, "apps/web/package.json").dependencies).toContain("@ai-sdk/google");
  });

  it("bridges Mastra agents into the CopilotKit runtime on Next.js", async () => {
    const files = await generate({
      frontend: ["next"],
      backend: "self",
      addons: ["mastra", "copilotkit"],
    });

    expect(read(files, "apps/web/src/ai/copilotkit.ts")).toContain("MastraAgent.getLocalAgents");
    expect(read(files, "apps/web/src/app/api/copilotkit/route.ts")).toContain("handleCopilotKit");
    expect(read(files, "apps/web/src/app/api/chat/route.ts")).toContain("handleChat");
    expect(read(files, "apps/web/src/components/copilot-chat.tsx")).toContain(
      'agentId="assistantAgent"',
    );
    expect(read(files, "apps/web/next.config.ts")).toContain('"@mastra/*"');
    expect(deps(files, "apps/web/package.json").dependencies).toEqual(
      expect.arrayContaining(["@copilotkit/runtime", "@copilotkit/react-core", "@ag-ui/mastra"]),
    );
  });

  it("uses CopilotKit's built-in agent without Mastra on Hono", async () => {
    const files = await generate({
      frontend: ["react-router"],
      backend: "hono",
      runtime: "node",
      addons: ["copilotkit"],
    });

    expect(read(files, "apps/server/src/ai/copilotkit.ts")).toContain("BuiltInAgent");
    expect(read(files, "apps/server/src/index.ts")).toContain('app.post("/copilotkit"');
    expect(files.has("apps/server/src/ai/chat.ts")).toBe(false);
    expect(read(files, "apps/web/src/routes/copilot.tsx")).toContain(
      "${ENV.VITE_SERVER_URL}/copilotkit",
    );
    expect(read(files, "apps/web/src/components/copilot-chat.tsx")).toContain('agentId="default"');
  });

  describe("with Better Auth", () => {
    const withAuth = {
      auth: "better-auth",
      database: "sqlite",
      orm: "drizzle",
      addons: ["mastra", "assistant-ui"],
    } satisfies Partial<CreateOptions>;

    it("requires a session on /chat and forwards only the chat fields to Mastra", async () => {
      const files = await generate({
        ...withAuth,
        frontend: ["next"],
        backend: "hono",
        runtime: "bun",
        api: "trpc",
      });

      const chat = read(files, "apps/server/src/ai/chat.ts");
      expect(chat).toContain('import { auth } from "../services"');
      expect(chat).toContain("auth.api.getSession");
      expect(chat).toContain("safeValidateUIMessages");
      // The raw request body must never reach handleChatStream: it accepts agent options.
      expect(chat).toContain("params: chat");
      expect(chat).not.toContain("await request.json()) as");

      expect(read(files, "apps/web/src/components/assistant-thread.tsx")).toContain(
        'credentials: "include"',
      );
      // The session cookie belongs to the API's domain, so the page checks it in the browser.
      const page = read(files, "apps/web/src/app/assistant/page.tsx");
      expect(page).toContain('"use client"');
      expect(page).toContain("useRequiredSession()");
      expect(read(files, "apps/web/src/app/dashboard/page.tsx")).toContain("useRequiredSession()");
      // Confirms with the server before redirecting: the session store can lag a fresh sign-in.
      const hook = read(files, "apps/web/src/lib/use-required-session.ts");
      expect(hook).toContain("authClient.getSession()");
      expect(hook).toContain('router.replace("/login")');

      // Memory belongs to the signed-in user, in Mastra's own database.
      expect(chat).toContain("resource: session.user.id");
      expect(chat).toContain("thread: `${session.user.id}:${chat.id}`");
      expect(read(files, "apps/server/src/mastra/agents/assistant-agent.ts")).toContain(
        "memory: new Memory()",
      );
      expect(read(files, "apps/server/src/mastra/index.ts")).toContain("new LibSQLStore(");
      expect(deps(files, "apps/server/package.json").dependencies).toEqual(
        expect.arrayContaining(["@mastra/libsql", "@mastra/memory"]),
      );
    });

    it("guards the CopilotKit runtime and scopes Mastra memory per user", async () => {
      const files = await generate({
        ...withAuth,
        addons: ["mastra", "copilotkit"],
        frontend: ["tanstack-router"],
        backend: "hono",
        runtime: "bun",
        api: "trpc",
      });

      const runtime = read(files, "apps/server/src/ai/copilotkit.ts");
      expect(runtime).toContain("auth.api.getSession");
      expect(runtime).toContain("resourceId: session.user.id");
      expect(runtime).not.toContain('resourceId: "copilotkit"');
      expect(read(files, "apps/web/src/components/copilot-chat.tsx")).toContain(
        'credentials="include"',
      );
      expect(read(files, "apps/web/src/routes/_auth/copilot.tsx")).toContain(
        'createFileRoute("/_auth/copilot")',
      );
      expect(files.has("apps/web/src/routes/copilot.tsx")).toBe(false);
    });

    it("mounts the TanStack Router page under the _auth layout", async () => {
      const files = await generate({
        ...withAuth,
        frontend: ["tanstack-router"],
        backend: "hono",
        runtime: "bun",
        api: "trpc",
      });

      expect(files.has("apps/web/src/routes/_auth/route.tsx")).toBe(true);
      expect(read(files, "apps/web/src/routes/_auth/assistant.tsx")).toContain(
        'createFileRoute("/_auth/assistant")',
      );
      expect(files.has("apps/web/src/routes/assistant.tsx")).toBe(false);
    });

    it("gates the React Router page with a session loader", async () => {
      const files = await generate({
        ...withAuth,
        addons: ["assistant-ui"],
        frontend: ["react-router"],
        backend: "hono",
        runtime: "node",
        api: "trpc",
      });

      const page = read(files, "apps/web/src/routes/assistant.tsx");
      expect(page).toContain("export async function clientLoader");
      expect(page).toContain('throw redirect("/login")');
      expect(read(files, "apps/server/src/ai/chat.ts")).toContain("auth.api.getSession");
    });

    it("checks the session in-process when Next.js hosts the agent", async () => {
      const files = await generate({ ...withAuth, frontend: ["next"], backend: "self" });

      expect(read(files, "apps/web/src/ai/chat.ts")).toContain(
        'import { auth } from "../services"',
      );
      expect(read(files, "apps/web/src/app/assistant/page.tsx")).toContain("auth.api.getSession");
      expect(read(files, "apps/web/src/app/dashboard/page.tsx")).toContain("auth.api.getSession");
      expect(files.has("apps/web/src/lib/use-required-session.ts")).toBe(false);
      // Same-origin requests already carry the session cookie.
      expect(read(files, "apps/web/src/components/assistant-thread.tsx")).not.toContain(
        "credentials",
      );
    });
  });

  it("leaves the chat endpoint and page open without auth", async () => {
    const files = await generate({
      frontend: ["next"],
      backend: "hono",
      runtime: "bun",
      addons: ["mastra", "assistant-ui"],
    });

    const chat = read(files, "apps/server/src/ai/chat.ts");
    expect(chat).not.toContain("getSession");
    expect(chat).not.toContain("memory:");
    expect(read(files, "apps/web/src/app/assistant/page.tsx")).not.toContain("redirect");
    expect(read(files, "apps/server/src/mastra/agents/assistant-agent.ts")).not.toContain("Memory");
    expect(deps(files, "apps/server/package.json").dependencies).not.toContain("@mastra/memory");
  });

  it("answers 503 with setup instructions when the model key is missing", async () => {
    const hono = await generate({
      frontend: ["next"],
      backend: "hono",
      runtime: "bun",
      addons: ["mastra", "copilotkit"],
    });
    for (const path of ["apps/server/src/ai/chat.ts", "apps/server/src/ai/copilotkit.ts"]) {
      expect(read(hono, path)).toContain("set GOOGLE_GENERATIVE_AI_API_KEY in apps/server/.env");
    }

    const self = await generate({ frontend: ["next"], backend: "self", addons: ["assistant-ui"] });
    expect(read(self, "apps/web/src/ai/chat.ts")).toContain(
      "set GOOGLE_GENERATIVE_AI_API_KEY in apps/web/.env",
    );
  });

  it("keeps the ai example route next to the Mastra chat route", async () => {
    const files = await generate({
      frontend: ["next"],
      backend: "hono",
      runtime: "node",
      examples: ["ai"],
      addons: ["mastra", "assistant-ui"],
    });

    const server = read(files, "apps/server/src/index.ts");
    expect(server).toContain('app.post("/ai"');
    expect(server).toContain('app.post("/chat"');
    expect(read(files, "apps/web/src/app/assistant/page.tsx")).toContain(
      "${ENV.NEXT_PUBLIC_SERVER_URL}/chat",
    );
  });
});
