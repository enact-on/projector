import { AUTH_EMAIL_ADDONS, type ProjectConfig, restrictsAppAccess } from "@better-t-stack/types";

/** Google's published reCAPTCHA v2 test keys: every check passes, for local development only. */
export const RECAPTCHA_TEST_SITE_KEY = "6LeIxAcTAAAAAJcZVRqyHh71UMIEGNQ_MXjiZKhI";
export const RECAPTCHA_TEST_SECRET_KEY = "6LeIxAcTAAAAAGG-vFI1TnRWxMZNFuojJ4WifJWe";

type AuthEnvConfig = Pick<ProjectConfig, "auth" | "addons" | "payments" | "emailDeploy"> &
  Partial<
    Pick<
      ProjectConfig,
      | "frontend"
      | "extraApps"
      | "userRoles"
      | "orm"
      | "database"
      | "dbSetup"
      | "api"
      | "rls"
      | "separateSessions"
      | "backend"
      | "runtime"
      | "serverDeploy"
    >
  >;

/**
 * Whether the API server runs as its own process that nothing names an environment for: its
 * local `.env` sets NODE_ENV=development. Frameworks that host the API (`self`) set NODE_ENV
 * themselves, Workers bind their environment, and varlock's schema declares NODE_ENV.
 */
function namesLocalEnvironment(config: AuthEnvConfig): boolean {
  return (
    config.backend !== undefined &&
    !["self", "convex", "none"].includes(config.backend) &&
    config.runtime !== "workers" &&
    !config.addons.includes("varlock")
  );
}

export type AuthAddonEnvVar = {
  key: string;
  value: string;
  /** Optional keys switch a feature off while empty instead of failing startup. */
  optional: boolean;
};

/** Server environment variables the Better Auth plugin addons read. */
export function getAuthAddonServerEnv(config: AuthEnvConfig): AuthAddonEnvVar[] {
  if (config.auth !== "better-auth") return [];
  const { addons } = config;
  const vars: AuthAddonEnvVar[] = [];

  if (namesLocalEnvironment(config)) {
    // Development-only behaviour (printed emails, no rate limits) needs NODE_ENV to name a
    // local environment; a deployment without it behaves as production.
    vars.push({ key: "NODE_ENV", value: "development", optional: true });
  }
  if (addons.includes("recaptcha")) {
    vars.push({ key: "RECAPTCHA_SECRET_KEY", value: RECAPTCHA_TEST_SECRET_KEY, optional: false });
  }
  if (addons.includes("auth-social")) {
    for (const key of [
      "GOOGLE_CLIENT_ID",
      "GOOGLE_CLIENT_SECRET",
      "GITHUB_CLIENT_ID",
      "GITHUB_CLIENT_SECRET",
    ]) {
      vars.push({ key, value: "", optional: true });
    }
  }
  if (addons.includes("auth-admin")) {
    vars.push({ key: "ADMIN_EMAILS", value: "", optional: true });
  }
  if (
    config.separateSessions === true ||
    (config.frontend !== undefined &&
      restrictsAppAccess({
        ...config,
        frontend: config.frontend,
        orm: config.orm ?? "none",
        database: config.database ?? "none",
        dbSetup: config.dbSetup ?? "none",
        api: config.api ?? "none",
        backend: config.backend ?? "none",
        runtime: config.runtime ?? "none",
        serverDeploy: config.serverDeploy ?? "none",
      }))
  ) {
    // Extra apps add `name=origin` here as they are generated.
    vars.push({ key: "APP_ORIGINS", value: "", optional: true });
  }
  if (addons.some((addon) => AUTH_EMAIL_ADDONS.includes(addon))) {
    vars.push({ key: "RESEND_API_KEY", value: "", optional: true });
    // Opt-in console logging when no provider is set (needed for local Workers development).
    vars.push({ key: "AUTH_EMAIL_DEV_LOG", value: "", optional: true });
    // Email deploy targets already require EMAIL_FROM.
    if (config.emailDeploy === "none") vars.push({ key: "EMAIL_FROM", value: "", optional: true });
  }
  if (addons.includes("auth-organization") && config.payments === "stripe") {
    vars.push({ key: "STRIPE_PRO_PRICE_ID", value: "", optional: true });
    vars.push({ key: "STRIPE_TEAM_PRICE_ID", value: "", optional: true });
  }
  return vars;
}

/** Keys the generated server env exposes as optional (`process.env.KEY`, varlock `@required=false`). */
export function getOptionalAuthEnvKeys(config: AuthEnvConfig): Set<string> {
  const keys = new Set(
    getAuthAddonServerEnv(config)
      .filter((entry) => entry.optional)
      .map((entry) => entry.key),
  );
  if (config.auth === "better-auth" && config.payments === "stripe") {
    // Billing stays off until both are set, so local development needs no Stripe account.
    keys.add("STRIPE_SECRET_KEY");
    keys.add("STRIPE_WEBHOOK_SECRET");
  }
  return keys;
}
