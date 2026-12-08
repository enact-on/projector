import { describe, expect, it } from "bun:test";

import { createVirtual } from "../src/index";
import { collectFiles } from "./setup";

type CreateOptions = Parameters<typeof createVirtual>[0];

const baseConfig = {
  projectName: "error-schema-test",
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
  backend: "hono",
  runtime: "bun",
  addons: ["turborepo"],
} satisfies Partial<CreateOptions>;

async function generate(overrides: Partial<CreateOptions>) {
  const result = await createVirtual({ ...baseConfig, ...overrides } as CreateOptions);
  if (result.isErr()) throw result.error;
  return collectFiles(result.value.root, result.value.root.path);
}

function file(files: Map<string, string>, path: string) {
  const content = files.get(path);
  if (content === undefined) throw new Error(`Missing ${path}`);
  return content;
}

describe("error boundaries", () => {
  it("wires router-wide error and not-found components into TanStack Router", async () => {
    const files = await generate({ frontend: ["tanstack-router"] });
    const main = file(files, "apps/web/src/main.tsx");
    expect(main).toContain("defaultErrorComponent: RouterErrorComponent");
    expect(main).toContain("defaultNotFoundComponent: NotFound");
    expect(file(files, "apps/web/src/components/route-error.tsx")).toContain(
      "export function RouterErrorComponent",
    );
  });

  it("wires error and not-found components into the TanStack Start router", async () => {
    const files = await generate({
      frontend: ["tanstack-start"],
      backend: "self",
      runtime: "none",
    });
    const router = file(files, "apps/web/src/router.tsx");
    expect(router).toContain("defaultErrorComponent: RouterErrorComponent");
    expect(router).toContain("defaultNotFoundComponent: NotFound");
  });

  it("renders the shared components from React Router's root ErrorBoundary", async () => {
    const files = await generate({ frontend: ["react-router"] });
    const root = file(files, "apps/web/src/root.tsx");
    expect(root).toContain("export function ErrorBoundary");
    expect(root).toContain("<NotFound />");
    expect(root).toContain("<RouteError");
    expect(file(files, "apps/web/src/components/not-found.tsx")).toContain('from "react-router"');
  });

  it("adds Next.js error, not-found and global-error files", async () => {
    const files = await generate({ frontend: ["next"], backend: "self", runtime: "none" });
    expect(file(files, "apps/web/src/app/error.tsx")).toContain('"use client"');
    expect(files.has("apps/web/src/app/not-found.tsx")).toBe(true);
    expect(file(files, "apps/web/src/app/global-error.tsx")).toContain("<html");
    expect(file(files, "apps/web/src/components/route-error.tsx")).toStartWith('"use client"');
  });

  it("wraps Solid routes in an Errored boundary", async () => {
    const files = await generate({ frontend: ["solid"] });
    const app = file(files, "apps/web/src/App.tsx");
    expect(app).toContain("<Errored fallback={(error, reset) => <RouteError");
    expect(files.has("apps/web/src/components/route-error.tsx")).toBe(true);
  });

  it.each([
    ["svelte", "apps/web/src/routes/+error.svelte", "page.status === 404"],
    ["nuxt", "apps/web/app/error.vue", "clearError("],
    ["astro", "apps/web/src/pages/500.astro", "Astro.props"],
  ] as const)("adds an error page to %s", async (frontend, path, marker) => {
    const files = await generate({ frontend: [frontend] });
    expect(file(files, path)).toContain(marker);
  });

  it("keeps Sentry's global-error.tsx when the Sentry addon is selected", async () => {
    const files = await generate({
      frontend: ["next"],
      backend: "self",
      runtime: "none",
      addons: ["turborepo", "sentry"],
    });
    expect(file(files, "apps/web/src/app/global-error.tsx")).toContain("Sentry.captureException");
  });

  it.each([
    ["hono", "bun", "app.notFound("],
    ["express", "node", "const errorHandler: express.ErrorRequestHandler"],
    ["fastify", "node", "fastify.setErrorHandler<FastifyError>"],
    ["elysia", "bun", ".onError(("],
  ] as const)("adds JSON 404 and 500 handlers to %s", async (backend, runtime, marker) => {
    const files = await generate({ frontend: ["tanstack-router"], backend, runtime });
    const index = file(files, "apps/server/src/index.ts");
    expect(index).toContain(marker);
    expect(index).toContain("Not Found");
    expect(index).toContain("Internal Server Error");
  });
});

describe("shared zod schemas", () => {
  const todoStack = {
    frontend: ["tanstack-router"],
    api: "orpc",
    database: "sqlite",
    orm: "drizzle",
    examples: ["todo"],
  } satisfies Partial<CreateOptions>;

  it("emits client-safe todo schemas without database imports", async () => {
    const files = await generate(todoStack);
    const schemas = file(files, "packages/api/src/schemas/todo.ts");
    expect(schemas).toContain("export const createTodoInput");
    expect(schemas).not.toMatch(/drizzle|\/db/);
  });

  it("validates drizzle router inputs with the shared schemas and outputs with the table schema", async () => {
    const files = await generate(todoStack);
    const router = file(files, "packages/api/src/routers/todo.ts");
    expect(router).toContain('from "../schemas/todo"');
    expect(router).toContain('import { createSelectSchema } from "drizzle-orm/zod"');
    expect(router).toContain(".output(z.array(todoRow))");
  });

  it("uses string ids for MongoDB", async () => {
    const files = await generate({ ...todoStack, database: "mongodb", orm: "prisma" });
    expect(file(files, "packages/api/src/schemas/todo.ts")).toContain("todoIdSchema = z.string()");
    expect(file(files, "packages/api/src/routers/todo.ts")).toContain(".output(todoSchema)");
  });

  it("validates the web todo form with the API's schema", async () => {
    for (const frontend of ["tanstack-router", "react-router", "next", "tanstack-start"] as const) {
      const self = frontend === "next" || frontend === "tanstack-start";
      const files = await generate({
        ...todoStack,
        frontend: [frontend],
        backend: self ? "self" : "hono",
        runtime: self ? "none" : "bun",
      });
      const page = [...files].find(
        ([path]) => path.startsWith("apps/web/src/") && /todos(\/page)?\.tsx$/.test(path),
      );
      expect(page?.[1]).toContain("createTodoInput.safeParse");
    }
  });
});
