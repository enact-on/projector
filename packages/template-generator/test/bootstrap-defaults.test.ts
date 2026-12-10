import { describe, expect, test } from "bun:test";

import {
  serializeBootstrapDefaults,
  updateBootstrapDefaults,
} from "../src/utils/bootstrap-defaults";

function script(defaults: string) {
  return `const PACKAGE_MANAGER = "pnpm";\nconst LOCAL_DEFAULTS: Defaults = ${defaults};\nconst NEXT = { a: 1 };\n`;
}

describe("updateBootstrapDefaults", () => {
  const generated = script(
    serializeBootstrapDefaults(
      new Map([["apps/web", new Map([["VITE_SERVER_URL", "http://localhost:3000"]])]]),
    ),
  );

  test("adds a new app's values, without generated secrets or empty keys", () => {
    const updated = updateBootstrapDefaults(generated, [
      [
        "apps/admin/.env",
        "BETTER_AUTH_SECRET=abc\nCORS_ORIGIN=http://a.test,https://b.test\nRESEND_API_KEY=\n",
      ],
      ["apps/admin/src/index.ts", "CORS_ORIGIN=ignored"],
    ]);
    expect(updated).toBe(
      script(
        serializeBootstrapDefaults(
          new Map([
            ["apps/admin", new Map([["CORS_ORIGIN", "http://a.test,https://b.test"]])],
            ["apps/web", new Map([["VITE_SERVER_URL", "http://localhost:3000"]])],
          ]),
        ),
      ),
    );
  });

  test("reads the block after a formatter rewrote quotes and commas", () => {
    const formatted = script(
      "{\n  'apps/web': { VITE_SERVER_URL: 'http://localhost:3000', 'PORT': \"3001\", },\n}",
    );
    const updated = updateBootstrapDefaults(formatted, [["apps/server/.env", "PORT=3000\n"]]);
    expect(updated).toContain('"apps/server": {\n    PORT: "3000",\n  },');
    expect(updated).toContain('VITE_SERVER_URL: "http://localhost:3000",\n    PORT: "3001",');
    expect(updated).toContain("const NEXT = { a: 1 };");
  });

  test("leaves the script alone when nothing changes or the block is gone", () => {
    expect(
      updateBootstrapDefaults(generated, [
        ["apps/web/.env", "VITE_SERVER_URL=http://localhost:3000\n"],
      ]),
    ).toBeUndefined();
    expect(
      updateBootstrapDefaults("const LOCAL_DEFAULTS = loadDefaults();", [
        ["apps/web/.env", "A=1\n"],
      ]),
    ).toBeUndefined();
  });
});
