const LOCAL_ENVIRONMENTS = new Set(["development", "test"]);

/**
 * Whether NODE_ENV names a local environment. Development-only behaviour (emails printed to the
 * console, no rate limits, Expo development origins) needs it, so a deployment that leaves
 * NODE_ENV unset behaves as production. Local development names it in the server's `.env`;
 * `next dev`, Vite and test runners set it themselves.
 *
 * Read at call time, after the server has loaded its `.env`: Better Auth's own `isProduction`
 * is fixed when the module loads, which can be before that.
 */
export function isLocalEnvironment(): boolean {
  const runtime = globalThis as { process?: { env?: Record<string, string | undefined> } };
  return LOCAL_ENVIRONMENTS.has(runtime.process?.env?.NODE_ENV ?? "");
}
