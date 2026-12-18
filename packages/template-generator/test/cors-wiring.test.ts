import { describe, expect, test } from "bun:test";

import { allowOriginOnServer } from "../src/generators/workspace-app-wiring";

const serverIndex = `app.use(
  "/*",
  cors({
    origin: ENV.CORS_ORIGIN,
  }),
);
`;

function envRuntime(getter: string) {
  return `config({ path: [".env"] });

export const ENV = {
${getter}
  get DATABASE_URL() { return required("DATABASE_URL"); },
};
`;
}

describe("allowOriginOnServer", () => {
  for (const [form, getter] of [
    ["one-line, as generated", `  get CORS_ORIGIN() { return required("CORS_ORIGIN"); },`],
    ["block, as formatted", `  get CORS_ORIGIN() {\n    return required("CORS_ORIGIN");\n  },`],
  ] as const) {
    test(`adds the extra origins getter after a ${form} CORS_ORIGIN getter`, () => {
      const files = new Map([
        [
          "apps/server/src/env.runtime.ts",
          envRuntime(getter).replace("config(", "process.env;\nconfig("),
        ],
        ["apps/server/src/index.ts", serverIndex],
        ["apps/server/.env", "CORS_ORIGIN=http://localhost:3001\n"],
        ["apps/server/.env.example", "CORS_ORIGIN=\n"],
        [
          "apps/server/src/env.schema.ts",
          'import z from "zod";\n\nconst fields = {\n  CORS_ORIGIN: z.url(),\n};\n',
        ],
      ]);
      const result = allowOriginOnServer(
        files,
        { backend: "hono", auth: "none" },
        "http://localhost:3003",
      );
      expect(result.manualSteps).toEqual([]);
      expect(result.updates.get("apps/server/src/env.runtime.ts")).toContain(
        "get ADDITIONAL_CORS_ORIGINS() {",
      );
      expect(result.updates.get("apps/server/.env")).toContain(
        "ADDITIONAL_CORS_ORIGINS=http://localhost:3003",
      );
      // The committed example lists the key empty; env:check validates both against the spec.
      expect(result.updates.get("apps/server/.env.example")).toBe(
        "CORS_ORIGIN=\nADDITIONAL_CORS_ORIGINS=\n",
      );
      expect(result.updates.get("apps/server/src/env.schema.ts")).toContain(
        "  ADDITIONAL_CORS_ORIGINS: z.string().min(1).optional(),\n  CORS_ORIGIN: z.url(),",
      );
    });
  }
});

describe("allowOriginOnServer with Better Auth", () => {
  for (const [form, trusted] of [
    ["one line", `    trustedOrigins: [env.CORS_ORIGIN, ...desktopOrigins],`],
    [
      "one origin per line",
      `    trustedOrigins: [\n      env.CORS_ORIGIN,\n      ...desktopOrigins,\n    ],`,
    ],
  ] as const) {
    test(`adds the extra origins to trustedOrigins written ${form}`, () => {
      const auth = `type AuthConfig = {\n  CORS_ORIGIN: string;\n};\n\nexport function createAuth(env: AuthConfig) {\n  return betterAuth({\n${trusted}\n  });\n}\n`;
      const files = new Map([
        [
          "apps/server/src/env.runtime.ts",
          envRuntime(`  get CORS_ORIGIN() { return required("CORS_ORIGIN"); },`).replace(
            "config(",
            "process.env;\nconfig(",
          ),
        ],
        ["apps/server/src/index.ts", serverIndex],
        ["packages/auth/src/index.ts", auth],
      ]);
      const result = allowOriginOnServer(
        files,
        { backend: "hono", auth: "better-auth" },
        "http://localhost:3003",
      );
      const updated = result.updates.get("packages/auth/src/index.ts") ?? "";
      expect(updated).toContain("ADDITIONAL_CORS_ORIGINS?: readonly string[];");
      expect(updated).toContain("env.CORS_ORIGIN, ...(env.ADDITIONAL_CORS_ORIGINS ?? [])");
    });
  }
});
