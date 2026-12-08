import { describe, expect, it } from "bun:test";

import { createVirtual } from "../src/index";
import { collectFiles } from "./setup";

type CreateOptions = Parameters<typeof createVirtual>[0];
type Addon = NonNullable<CreateOptions["addons"]>[number];

const ALL_AUTH_ADDONS = [
  "auth-organization",
  "auth-admin",
  "auth-two-factor",
  "auth-passkey",
  "auth-magic-link",
  "auth-email-otp",
  "auth-social",
  "auth-emails",
] as const satisfies readonly Addon[];

const baseConfig = {
  projectName: "better-auth-addons",
  packageManager: "bun",
  install: false,
  git: false,
  frontend: ["tanstack-router"],
  backend: "hono",
  runtime: "bun",
  database: "sqlite",
  orm: "drizzle",
  api: "trpc",
  auth: "better-auth",
  payments: "none",
  examples: ["none"],
  dbSetup: "none",
  webDeploy: "none",
  serverDeploy: "none",
  addons: [],
} satisfies Partial<CreateOptions>;

async function generate(overrides: Partial<CreateOptions>) {
  const result = await createVirtual({ ...baseConfig, ...overrides } as CreateOptions);
  if (result.isErr()) throw result.error;
  return collectFiles(result.value.root, result.value.root.path);
}

async function generateError(overrides: Partial<CreateOptions>) {
  const result = await createVirtual({ ...baseConfig, ...overrides } as CreateOptions);
  return result.isErr() ? result.error.message : undefined;
}

describe("Better Auth plugin addons", () => {
  it("wires organizations to Stripe plans when both are selected", async () => {
    const files = await generate({
      payments: "stripe",
      addons: ["auth-organization", "auth-emails"],
    });

    const auth = files.get("packages/auth/src/index.ts") ?? "";
    expect(auth).toContain("organization({");
    expect(auth).toContain("organization: { enabled: true }");
    expect(auth).toContain("authorizeReference");
    expect(auth).toContain("getActivePlan(await billingAdapter, organization.id)");
    expect(auth).toContain("/accept-invitation/");
    expect(files.has("packages/auth/src/plans.ts")).toBe(true);
    expect(files.has("packages/auth/src/lib/email.ts")).toBe(true);

    const payments = files.get("apps/web/src/lib/payments.ts") ?? "";
    expect(payments).toContain('customerType: "organization"');
    expect(payments).toContain("useActiveOrganization");

    const schema = files.get("packages/db/src/schema/auth.ts") ?? "";
    expect(schema).toContain("organization");
    expect(schema).toContain("invitation");
    expect(schema).toContain("subscription");
    expect(schema).toContain("activeOrganizationId");

    expect(files.has("apps/web/src/components/auth/organization-billing.tsx")).toBe(true);
    expect(files.has("apps/web/src/routes/organization.tsx")).toBe(true);
    expect(files.has("apps/web/src/routes/accept-invitation.$id.tsx")).toBe(true);
    expect(files.get("apps/server/.env") ?? "").toContain("STRIPE_PRO_PRICE_ID");
  });

  it("keeps organizations unbilled without Stripe", async () => {
    const files = await generate({ addons: ["auth-organization"] });

    const auth = files.get("packages/auth/src/index.ts") ?? "";
    expect(auth).toContain("membershipLimit: 100");
    expect(auth).not.toContain("billingAdapter");
    expect(files.has("packages/auth/src/plans.ts")).toBe(false);
    expect(files.has("apps/web/src/components/auth/organization-billing.tsx")).toBe(false);
    expect(files.get("apps/web/src/components/auth/organization-settings.tsx") ?? "").not.toContain(
      "OrganizationBilling",
    );
  });

  it("registers each selected plugin on the server and client", async () => {
    const files = await generate({ addons: [...ALL_AUTH_ADDONS, "recaptcha"] });

    const auth = files.get("packages/auth/src/index.ts") ?? "";
    for (const plugin of ["admin(", "twoFactor(", "passkey(", "magicLink(", "emailOTP("]) {
      expect(auth).toContain(plugin);
    }
    expect(auth).toContain('provider: "google-recaptcha"');
    expect(auth).toContain('"/request-password-reset"');
    expect(auth).toContain("requireEmailVerification: true");
    expect(auth).toContain("socialProviders");
    expect(auth).toContain('"/two-factor/*"');

    const client = files.get("apps/web/src/lib/auth-client.ts") ?? "";
    for (const plugin of [
      "organizationClient()",
      "adminClient()",
      "twoFactorClient(",
      "passkeyClient()",
      "magicLinkClient()",
      "emailOTPClient()",
    ]) {
      expect(client).toContain(plugin);
    }

    const signIn = files.get("apps/web/src/components/sign-in-form.tsx") ?? "";
    expect(signIn).toContain("RecaptchaWidget as CaptchaWidget");
    expect(signIn).toContain("VITE_RECAPTCHA_SITE_KEY");
    expect(signIn).toContain("/forgot-password");
    expect(signIn).toContain("<AlternativeSignIn />");
    expect(signIn).toContain("twoFactorRedirect");

    const signUp = files.get("apps/web/src/components/sign-up-form.tsx") ?? "";
    expect(signUp).toContain("Check your inbox");
    expect(signUp).not.toContain("useNavigate");

    for (const route of [
      "forgot-password",
      "reset-password",
      "two-factor",
      "settings",
      "organization",
      "admin",
    ]) {
      expect(files.has(`apps/web/src/routes/${route}.tsx`)).toBe(true);
    }

    const webPackage = JSON.parse(files.get("apps/web/package.json") ?? "{}");
    expect(webPackage.dependencies).toHaveProperty("@better-auth/passkey");
    expect(webPackage.dependencies).toHaveProperty("react-qr-code");
    const authPackage = JSON.parse(files.get("packages/auth/package.json") ?? "{}");
    expect(authPackage.dependencies).toHaveProperty("@better-auth/passkey");
    // createAuth's declarations reference its types, so packages/auth must resolve it directly.
    expect(authPackage.dependencies).toHaveProperty("@simplewebauthn/server");

    const serverEnv = files.get("apps/server/.env") ?? "";
    expect(serverEnv).toContain("RECAPTCHA_SECRET_KEY=");
    expect(serverEnv).toContain("ADMIN_EMAILS=");
    expect(files.get("apps/web/.env") ?? "").toContain("VITE_RECAPTCHA_SITE_KEY=");
  });

  it("leaves the default Better Auth output alone without plugin addons", async () => {
    const files = await generate({});

    const auth = files.get("packages/auth/src/index.ts") ?? "";
    expect(auth).toContain("emailAndPassword: { enabled: true },");
    expect(auth).toContain("return betterAuth({");
    expect(auth).not.toContain("organization(");
    expect([...files.keys()].some((path) => path.includes("components/auth/"))).toBe(false);
    expect(files.get("apps/web/src/components/sign-in-form.tsx") ?? "").not.toContain(
      "CaptchaWidget",
    );
  });

  it.each([
    ["next", "apps/web/src/app/accept-invitation/[id]/page.tsx", "await params"],
    ["react-router", "apps/web/src/routes/accept-invitation.$id.tsx", "useParams"],
    ["tanstack-start", "apps/web/src/routes/accept-invitation.$id.tsx", "Route.useParams"],
  ] as const)("generates the invitation route for %s", async (frontend, path, marker) => {
    const files = await generate({ frontend: [frontend], addons: ["auth-organization"] });
    expect(files.get(path) ?? "").toContain(marker);
  });

  it("rejects unsupported combinations", async () => {
    expect(await generateError({ addons: ["turnstile", "recaptcha"] })).toBeDefined();
    expect(await generateError({ auth: "none", addons: ["auth-organization"] })).toBeDefined();
    expect(
      await generateError({ database: "none", orm: "none", addons: ["auth-admin"] }),
    ).toContain("database");
    expect(
      await generateError({ frontend: ["svelte"], api: "orpc", addons: ["auth-two-factor"] }),
    ).toBeDefined();
  });
});
