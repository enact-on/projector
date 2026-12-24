import { describe, expect, it } from "bun:test";
import { join } from "node:path";
import { parseEnv } from "node:util";

import { generateReproducibleCommand } from "@better-t-stack/template-generator";
import fs from "fs-extra";

import { createVirtual } from "../src/index";
import type { ProjectConfig } from "../src/types";
import { collectFiles, SMOKE_DIR } from "./setup";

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
  it("offers only the social providers the server has keys for", async () => {
    const files = await generate({
      frontend: ["tanstack-router", "native-uniwind"],
      addons: ["auth-social"],
    });

    const auth = files.get("packages/auth/src/index.ts") ?? "";
    expect(auth).toContain('"/social-providers"');
    expect(auth).toContain("ctx.context.socialProviders.map((provider) => provider.id)");

    for (const [lib, signIn, settings] of [
      [
        "apps/web/src/lib/social-providers.ts",
        "apps/web/src/components/auth/social-sign-in.tsx",
        "apps/web/src/components/auth/account-settings.tsx",
      ],
      [
        "apps/native/lib/social-providers.ts",
        "apps/native/components/auth/social-sign-in.tsx",
        "apps/native/app/settings.tsx",
      ],
    ] as const) {
      expect(files.get(lib)).toContain('$fetch<SocialProvidersResponse>("/social-providers"');
      for (const component of [signIn, settings]) {
        const source = files.get(component) ?? "";
        expect(source, component).toContain("useSocialProviders()");
        // The provider list lives in the shared module, not in each screen.
        expect(source, component).not.toContain('{ id: "google", label: "Google" }');
      }
      // Linked providers stay listed so they can still be disconnected.
      expect(files.get(settings)).toContain(
        "accounts.some((account) => account.providerId === provider.id)",
      );
    }
  });

  it("starts without Stripe keys and keeps billing off until both are set", async () => {
    const files = await generate({
      payments: "stripe",
      addons: ["auth-organization", "env-check"],
    });

    const auth = files.get("packages/auth/src/index.ts") ?? "";
    expect(auth).toContain("STRIPE_SECRET_KEY?: string;");
    expect(auth).toContain(
      "const billingEnabled = Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET);",
    );
    // No customer is created while billing is off, and billing endpoints refuse.
    expect(auth).toContain("createCustomerOnSignUp: billingEnabled,");
    expect(auth).toContain('id: "billing-disabled"');
    expect(auth).toMatch(
      /!billingEnabled &&\s+\(context\.path\?\.startsWith\("\/subscription\/"\)/,
    );

    const runtime = files.get("apps/server/src/env.runtime.ts") ?? "";
    expect(runtime).toContain("get STRIPE_SECRET_KEY() { return process.env.STRIPE_SECRET_KEY; }");
    expect(runtime).toContain(
      "get STRIPE_WEBHOOK_SECRET() { return process.env.STRIPE_WEBHOOK_SECRET; }",
    );
    const schema = files.get("apps/server/src/env.schema.ts") ?? "";
    expect(schema).toContain("STRIPE_SECRET_KEY: z.string().min(1).optional()");
    expect(schema).toContain("STRIPE_WEBHOOK_SECRET: z.string().min(1).optional()");
  });

  it("wires organizations to Stripe plans when both are selected", async () => {
    const files = await generate({
      payments: "stripe",
      addons: ["auth-organization", "auth-emails"],
    });

    const auth = files.get("packages/auth/src/index.ts") ?? "";
    expect(auth).toContain("organization({");
    expect(auth).toContain("organization: { enabled: true }");
    expect(auth).toContain("authorizeReference");
    expect(auth).toContain("getActivePlan(await authAdapter.current, organizationId)");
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

  it("queries organization data only after the session is known", async () => {
    const files = await generate({
      frontend: ["tanstack-router", "native-uniwind"],
      addons: ["auth-organization"],
    });
    // The page component only resolves the session; the workspace it renders once signed in
    // runs the organization queries.
    const gates = [
      [
        "apps/web/src/components/auth/organization-settings.tsx",
        "export function OrganizationSettings(",
      ],
      ["apps/native/app/organization.tsx", "export default function OrganizationScreen("],
    ] as const;
    for (const [path, gate] of gates) {
      const source = files.get(path) ?? "";
      const start = source.indexOf(gate);
      expect(start).toBeGreaterThan(-1);
      const end = source.indexOf("\nfunction ", start);
      const page = source.slice(start, end === -1 ? undefined : end);
      expect(page).toContain("authClient.useSession()");
      expect(page).toContain("<OrganizationWorkspace");
      expect(page).toContain("key={session.user.id}");
      expect(page).toContain("userId={session.user.id}");
      expect(page).not.toContain("useActiveOrganization");
      expect(page).not.toContain("useListOrganizations");
      expect(source.slice(end)).toContain("authClient.useActiveOrganization()");
    }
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
    expect(signUp).toContain("/verify-email?email=");
    expect(signUp).not.toContain("useNavigate");

    for (const route of [
      "verify-email",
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

  it("verifies email and resets passwords by link with auth-emails", async () => {
    const files = await generate({ addons: ["auth-emails"] });

    const auth = files.get("packages/auth/src/index.ts") ?? "";
    expect(auth).toContain("requireEmailVerification: true");
    expect(auth).toContain("sendResetPassword");
    // The sign-in screen sends its own link, so sign-in carries no callbackURL to redirect to.
    expect(auth).toContain("sendOnSignIn: false");

    const signIn = files.get("apps/web/src/components/sign-in-form.tsx") ?? "";
    expect(signIn).toContain('"EMAIL_NOT_VERIFIED"');
    expect(signIn).toContain("authClient.sendVerificationEmail");
    expect(signIn).not.toContain("callbackURL: `${window.location.origin}/dashboard`");

    const verify = files.get("apps/web/src/components/auth/verify-email.tsx") ?? "";
    expect(verify).toContain("authClient.sendVerificationEmail");
    expect(verify).toContain('params.get("error")');
    expect(verify).not.toContain("emailOtp");

    const forgot = files.get("apps/web/src/components/auth/forgot-password-form.tsx") ?? "";
    expect(forgot).toContain("authClient.requestPasswordReset");
    expect(forgot).toContain("/reset-password");
    expect(files.has("apps/web/src/routes/reset-password.tsx")).toBe(true);
  });

  it("derives form field ids so two forms on one page never collide", async () => {
    const files = await generate({ addons: [...ALL_AUTH_ADDONS] });
    const components = [...files].filter(([path]) =>
      path.startsWith("apps/web/src/components/auth/"),
    );
    expect(components.length).toBeGreaterThan(0);
    for (const [path, source] of components) {
      expect({ path, fixedIds: source.match(/\b(?:id|htmlFor)="[^"]+"/g) }).toEqual({
        path,
        fixedIds: null,
      });
    }
  });

  it("posts forms and waits for hydration before enabling submit", async () => {
    for (const frontend of ["tanstack-router", "react-router", "tanstack-start", "next"] as const) {
      const files = await generate({ frontend: [frontend], addons: [...ALL_AUTH_ADDONS] });
      expect(files.has("apps/web/src/lib/use-hydrated.ts")).toBe(true);

      const forms = [...files].filter(
        ([path, source]) => path.startsWith("apps/web/src/") && /<form(?=[\s>])/.test(source),
      );
      expect(forms.length).toBeGreaterThan(0);
      for (const [path, source] of forms) {
        // A submit before hydration falls back to a native submit; GET would put passwords in the URL.
        expect({ path, unposted: /<form(?![^>]*method="post")(?=[\s>])/.test(source) }).toEqual({
          path,
          unposted: false,
        });
        if (source.includes('type="submit"')) {
          expect({ path, gated: source.includes("!hydrated ||") }).toEqual({ path, gated: true });
        }
      }
    }
  });

  it("compiles the React Email templates the auth package sends", async () => {
    for (const api of ["orpc", "trpc"] as const) {
      const files = await generate({ api, addons: ["auth-emails"], emailRenderer: "react-email" });

      // packages/auth imports the email renderers, which are .tsx modules.
      const tsconfig = JSON.parse(files.get("packages/auth/tsconfig.json") ?? "{}");
      expect(tsconfig.compilerOptions.jsx).toBe("react-jsx");
      if (api === "orpc") expect(tsconfig.include).toContain("src/**/*.tsx");

      // The server may compile them with `jsxImportSource: hono/jsx`; the pragma keeps React.
      for (const template of ["verify-email", "reset-password", "welcome"]) {
        const source = files.get(`packages/email/src/templates/${template}.tsx`) ?? "";
        expect(
          source.startsWith("/** @jsxRuntime automatic */\n/** @jsxImportSource react */"),
        ).toBe(true);
      }
    }
  });

  it("verifies email and resets passwords by code with auth-email-otp alone", async () => {
    const files = await generate({ addons: ["auth-email-otp"] });

    const auth = files.get("packages/auth/src/index.ts") ?? "";
    expect(auth).toContain("requireEmailVerification: true");
    expect(auth).toContain("revokeSessionsOnPasswordReset: true");
    expect(auth).toContain("overrideDefaultEmailVerification: true");
    expect(auth).toContain('storeOTP: "hashed"');
    expect(auth).not.toContain("sendResetPassword");
    // The plugin's own 3-per-minute limits on its endpoints stay in force.
    expect(auth).not.toContain('"/sign-in/email-otp":');

    const signIn = files.get("apps/web/src/components/sign-in-form.tsx") ?? "";
    expect(signIn).toContain('"EMAIL_NOT_VERIFIED"');
    expect(signIn).not.toContain("sendVerificationEmail");
    expect(signIn).toContain("/forgot-password");

    const signUp = files.get("apps/web/src/components/sign-up-form.tsx") ?? "";
    expect(signUp).toContain("/verify-email?email=");
    expect(signUp).not.toContain("callbackURL");

    const verify = files.get("apps/web/src/components/auth/verify-email.tsx") ?? "";
    expect(verify).toContain("authClient.emailOtp.verifyEmail");
    expect(verify).toContain('type: "email-verification"');

    const forgot = files.get("apps/web/src/components/auth/forgot-password-form.tsx") ?? "";
    expect(forgot).toContain("authClient.emailOtp.requestPasswordReset");
    expect(forgot).toContain("authClient.emailOtp.resetPassword");
    expect(forgot).not.toContain("/reset-password`");
    expect(files.has("apps/web/src/routes/forgot-password.tsx")).toBe(true);
    expect(files.has("apps/web/src/routes/verify-email.tsx")).toBe(true);
    expect(files.has("apps/web/src/routes/reset-password.tsx")).toBe(false);

    // A code-verified address guards invitations as a link-verified one does.
    const withOrgs = await generate({ addons: ["auth-email-otp", "auth-organization"] });
    expect(withOrgs.get("packages/auth/src/index.ts") ?? "").toContain(
      "requireEmailVerificationOnInvitation: true",
    );
  });

  it("keeps links for verification when auth-emails and auth-email-otp are both selected", async () => {
    const files = await generate({ addons: ["auth-emails", "auth-email-otp", "auth-magic-link"] });

    const auth = files.get("packages/auth/src/index.ts") ?? "";
    expect(auth).not.toContain("overrideDefaultEmailVerification");
    expect(auth).toContain('storeOTP: "hashed"');
    expect(auth).toContain('storeToken: "hashed"');
    expect(files.get("apps/web/src/components/auth/verify-email.tsx") ?? "").not.toContain(
      "emailOtp",
    );
    expect(files.get("apps/web/src/components/auth/alternative-sign-in.tsx") ?? "").toContain(
      "readOnly={codeSent}",
    );
  });

  it("keeps two-factor accounts out of email-only sign-in", async () => {
    const files = await generate({
      addons: ["auth-two-factor", "auth-email-otp", "auth-magic-link"],
    });
    const auth = files.get("packages/auth/src/index.ts") ?? "";
    expect(auth).toContain("EMAIL_ONLY_SIGN_IN_PATHS");
    for (const path of [
      '"/sign-in/email-otp"',
      '"/email-otp/verify-email"',
      '"/magic-link/verify"',
    ]) {
      expect(auth).toContain(path);
    }
    expect(auth).toContain("twoFactorEnabled");

    const withoutTwoFactor = await generate({ addons: ["auth-email-otp", "auth-magic-link"] });
    expect(withoutTwoFactor.get("packages/auth/src/index.ts") ?? "").not.toContain(
      "EMAIL_ONLY_SIGN_IN_PATHS",
    );
  });

  it("captchas the code-based password reset request", async () => {
    const files = await generate({ addons: ["auth-email-otp", "recaptcha"] });
    expect(files.get("packages/auth/src/index.ts") ?? "").toContain(
      '"/email-otp/request-password-reset"',
    );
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

  it("adds account settings for email changes, linked accounts and deletion", async () => {
    const files = await generate({
      payments: "stripe",
      addons: ["auth-emails", "auth-social", "auth-organization"],
    });

    const auth = files.get("packages/auth/src/index.ts") ?? "";
    expect(auth).toContain("changeEmail: {");
    expect(auth).toContain('kind: "change-email"');
    expect(auth).toContain("deleteUser: {");
    expect(auth).toContain("beforeDelete");
    expect(auth).toContain("isOwnerRole");
    expect(auth).toContain("Cancel your subscription before deleting your account.");

    const settings = files.get("apps/web/src/components/auth/account-settings.tsx") ?? "";
    expect(settings).toContain("authClient.changeEmail(");
    expect(settings).toContain("authClient.linkSocial(");
    expect(settings).toContain("authClient.unlinkAccount({ accountId");
    expect(settings).toContain("authClient.deleteUser(");
    expect(files.get("apps/web/src/components/auth/organization-settings.tsx") ?? "").toContain(
      "authClient.organization.delete(",
    );
  });

  it("reads the session refetch and linked-account reload only where a section uses them", async () => {
    const path = "apps/web/src/components/auth/account-settings.tsx";
    const without = (await generate({ addons: ["auth-organization"] })).get(path) ?? "";
    expect(without).toContain("authClient.deleteUser(");
    expect(without).toContain("const { data: session, isPending } = authClient.useSession();");
    expect(without).toContain("const { accounts } = useLinkedAccounts();");

    const withAll = (await generate({ addons: ["auth-emails", "auth-social"] })).get(path) ?? "";
    expect(withAll).toContain("isPending, refetch } = authClient.useSession();");
    expect(withAll).toContain("const { accounts, reload } = useLinkedAccounts();");
  });

  // The eslint addon's `recommended` preset errors on prefer-const; oxlint runs the same rule.
  it.each<[string, Partial<CreateOptions>]>([
    ["organizations", { addons: ["auth-organization", "auth-admin", "auth-emails"] }],
    ["Stripe", { payments: "stripe", addons: ["auth-two-factor"] }],
  ])("declares the deferred auth adapter so prefer-const passes (%s)", async (name, overrides) => {
    const auth = (await generate(overrides)).get("packages/auth/src/index.ts") ?? "";
    expect(auth).toContain("beforeDelete: async");
    const dir = join(SMOKE_DIR, `auth-lint-${name}`);
    await fs.outputFile(join(dir, "index.ts"), auth);
    // Its own config, so the repository's lint plugins stay out of it.
    await fs.outputJson(join(dir, "oxlintrc.json"), { rules: { "prefer-const": "error" } });
    const oxlint = join(import.meta.dir, "../../../node_modules/.bin/oxlint");
    const lint = Bun.spawnSync([oxlint, "-c", join(dir, "oxlintrc.json"), join(dir, "index.ts")]);
    expect(lint.stdout.toString()).not.toContain("eslint(prefer-const)");
    expect(lint.exitCode).toBe(0);
  });

  it("changes the email by code with auth-email-otp alone", async () => {
    const files = await generate({ addons: ["auth-email-otp"] });
    const auth = files.get("packages/auth/src/index.ts") ?? "";
    expect(auth).toContain("changeEmail: { enabled: true, verifyCurrentEmail: true }");
    expect(auth).not.toContain("beforeDelete: async");
    expect(files.get("apps/web/src/components/auth/account-settings.tsx") ?? "").toContain(
      "authClient.emailOtp.requestEmailChange(",
    );
  });

  it("generates the Expo auth screens for a native-only project", async () => {
    const files = await generate({
      frontend: ["native-uniwind"],
      addons: ["auth-emails", "auth-social", "auth-two-factor", "auth-organization"],
    });

    for (const path of [
      "apps/native/components/auth/ui.tsx",
      "apps/native/components/auth/social-sign-in.tsx",
      "apps/native/components/auth/two-factor-settings.tsx",
      "apps/native/app/verify-email.tsx",
      "apps/native/app/forgot-password.tsx",
      "apps/native/app/reset-password.tsx",
      "apps/native/app/two-factor.tsx",
      "apps/native/app/settings.tsx",
      "apps/native/app/organization.tsx",
    ]) {
      expect(files.has(path)).toBe(true);
    }
    expect(files.get("apps/native/components/auth/ui.tsx") ?? "").toContain("heroui-native");
    expect(files.get("apps/native/components/sign-in.tsx") ?? "").toContain("/forgot-password");

    const client = files.get("apps/native/lib/auth-client.ts") ?? "";
    expect(client).toContain("organizationClient()");
    expect(client).toContain('router.push("/two-factor")');
    expect(client).not.toContain("passkeyClient");

    // No web app: invitation emails point to the mobile app, without a link mail clients drop.
    const server = files.get("packages/auth/src/index.ts") ?? "";
    expect(server).toContain(
      "sendInvitationEmail: async ({ email, organization: invitedTo, inviter })",
    );
    expect(server).not.toContain("/accept-invitation/");
    // Expo Go origins are trusted in local development only, and emailed links refuse app schemes.
    expect(server).toContain('...(isLocal ? ["exp://", "http://localhost:8081"] : [])');
    expect(server).toContain('"/send-verification-email"');
    expect(server).toContain("emailed links cannot open the app");
    expect([...files.keys()].some((path) => path.startsWith("apps/web/"))).toBe(false);
  });

  it.each([
    ["native-bare", "NAV_THEME"],
    ["native-unistyles", "react-native-unistyles"],
  ] as const)("uses the %s styling in the Expo auth kit", async (frontend, marker) => {
    const files = await generate({ frontend: [frontend], addons: ["auth-email-otp"] });
    expect(files.get("apps/native/components/auth/ui.tsx") ?? "").toContain(marker);
    expect(files.get("apps/native/app/verify-email.tsx") ?? "").toContain(
      "authClient.emailOtp.verifyEmail(",
    );
    expect(files.has("apps/native/app/reset-password.tsx")).toBe(false);
    expect(files.has("apps/native/app/organization.tsx")).toBe(false);
  });

  it("leaves the Expo app's default forms without plugin addons", async () => {
    const files = await generate({ frontend: ["tanstack-router", "native-bare"] });
    expect(files.has("apps/native/components/auth/ui.tsx")).toBe(false);
    expect(files.get("apps/native/components/sign-in.tsx") ?? "").not.toContain(
      "@/components/auth/ui",
    );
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
    expect(
      await generateError({ frontend: ["native-bare"], addons: ["auth-passkey"] }),
    ).toBeDefined();
    expect(
      await generateError({ frontend: ["native-bare"], addons: ["auth-magic-link"] }),
    ).toBeDefined();
    expect(
      await generateError({ frontend: ["tanstack-router", "native-bare"], addons: ["recaptcha"] }),
    ).toContain("recaptcha");
  });
});

describe("API role and tenant guards", () => {
  const apiIndex = (files: Map<string, string>) => files.get("packages/api/src/index.ts") ?? "";
  const apiDependencies = (files: Map<string, string>) =>
    Object.keys(JSON.parse(files.get("packages/api/package.json") ?? "{}").dependencies ?? {});

  it.each(["trpc", "orpc"] as const)(
    "adds orgProcedure and adminProcedure with routes that use them (%s)",
    async (api) => {
      const files = await generate({ api, addons: ["auth-organization", "auth-admin"] });

      const index = apiIndex(files);
      expect(index).toContain("export const orgProcedure");
      expect(index).toContain("export const adminProcedure");
      // Membership comes from the database on every call, not from the session alone.
      expect(index).toContain("findMembership(");

      const router = files.get("packages/api/src/routers/index.ts") ?? "";
      expect(router).toContain("activeOrganization: orgProcedure");
      expect(router).toContain("adminData: adminProcedure");

      const access = files.get("packages/api/src/access.ts") ?? "";
      expect(access).toContain("export function hasRole");
      expect(access).toContain("export async function findMembership");
    },
  );

  it("adds only the admin guard without organizations", async () => {
    const files = await generate({ addons: ["auth-admin"] });

    expect(apiIndex(files)).toContain("export const adminProcedure");
    expect(apiIndex(files)).not.toContain("orgProcedure");
    expect(files.get("packages/api/src/access.ts") ?? "").not.toContain("findMembership");
    expect(apiDependencies(files)).not.toContain("drizzle-orm");
  });

  it("adds only the tenant guard without the admin plugin", async () => {
    const files = await generate({ addons: ["auth-organization"] });

    expect(apiIndex(files)).toContain("export const orgProcedure");
    expect(apiIndex(files)).not.toContain("adminProcedure");
    expect(files.get("packages/api/src/routers/index.ts") ?? "").not.toContain("adminData");
  });

  it("leaves the API without guards when neither addon is selected", async () => {
    const files = await generate({ addons: ["auth-two-factor"] });

    expect(apiIndex(files)).not.toMatch(/orgProcedure|adminProcedure/);
    expect(files.has("packages/api/src/access.ts")).toBe(false);
  });

  it.each([
    { database: "sqlite", orm: "drizzle", dependency: "drizzle-orm", query: "db/schema/auth" },
    { database: "postgres", orm: "prisma", dependency: "@prisma/client", query: "db.member" },
    { database: "mongodb", orm: "mongoose", dependency: "mongoose", query: "ObjectId" },
  ] as const)(
    "reads membership through $orm and depends on it",
    async ({ database, orm, dependency, query }) => {
      const files = await generate({ database, orm, addons: ["auth-organization"] });

      expect(files.get("packages/api/src/access.ts") ?? "").toContain(query);
      expect(apiDependencies(files)).toContain(dependency);
    },
  );
});

describe("User types, app access and row-level security", () => {
  const permissions = (files: Map<string, string>) =>
    files.get("packages/auth/src/permissions.ts") ?? "";
  const adminApp = [
    { kind: "frontend", name: "admin", frontend: "tanstack-router" },
  ] as NonNullable<CreateOptions["extraApps"]>;

  it("defines admin and user roles with the admin plugin alone", async () => {
    const files = await generate({ addons: ["auth-admin"] });

    const source = permissions(files);
    expect(source).toContain('export const USER_ROLES = ["admin", "user"] as const');
    expect(source).toContain('export const DEFAULT_USER_ROLE: UserRole = "user"');
    expect(source).toContain("export function hasPlatformPermission");
    expect(source).not.toContain("organizationAc");
    expect(files.get("packages/auth/src/index.ts") ?? "").toContain("roles: platformRoles");
    expect(files.has("packages/auth/src/app-access.ts")).toBe(false);
    expect(files.has("packages/db/src/schema/profiles.ts")).toBe(false);
  });

  it("defines organization roles with a billing permission alone", async () => {
    const files = await generate({ addons: ["auth-organization"] });

    const source = permissions(files);
    expect(source).toContain("export const organizationAc");
    expect(source).toContain("billing");
    expect(source).not.toContain("platformAc");
    expect(files.get("packages/api/src/routers/index.ts") ?? "").toContain(
      'billing: orgPermissionProcedure({ billing: ["view"] })',
    );
  });

  it("adds permission guards to the API", async () => {
    const files = await generate({ addons: ["auth-admin", "auth-organization"] });

    const index = files.get("packages/api/src/index.ts") ?? "";
    expect(index).toContain("export const permissionProcedure");
    expect(index).toContain("export const orgPermissionProcedure");
    expect(index).toContain("hasRole(");
    expect(index).not.toContain("withTenant");
  });

  it("writes no permissions file without the role addons", async () => {
    const files = await generate({ addons: ["auth-two-factor"] });

    expect(files.has("packages/auth/src/permissions.ts")).toBe(false);
  });

  it("adds named user types with the first non-admin as the default", async () => {
    const files = await generate({
      addons: ["auth-admin"],
      userRoles: [{ name: "admin" }, { name: "customer" }, { name: "vendor" }],
    });

    const source = permissions(files);
    expect(source).toContain('export const USER_ROLES = ["admin", "customer", "vendor"] as const');
    expect(source).toContain('export const DEFAULT_USER_ROLE: UserRole = "customer"');
  });

  it("adds the admin plugin when user types are given without it", async () => {
    const files = await generate({ userRoles: [{ name: "admin" }, { name: "user" }] });

    expect(files.get("packages/auth/src/index.ts") ?? "").toContain("admin({");
  });

  it.each(["sqlite", "postgres", "mysql"] as const)(
    "creates a profile table for each chosen user type (%s)",
    async (database) => {
      const files = await generate({
        database,
        addons: ["auth-admin"],
        userRoles: [{ name: "admin" }, { name: "user" }, { name: "vendor", profileTable: true }],
      });

      const profiles = files.get("packages/db/src/schema/profiles.ts") ?? "";
      expect(profiles).toContain('"vendor_profile"');
      expect(profiles).not.toContain('"user_profile"');
      expect(profiles).toContain('onDelete: "cascade"');
      expect(files.get("packages/db/src/schema/index.ts") ?? "").toContain(
        'export * from "./profiles"',
      );
    },
  );

  it("checks the request's app when a user type is kept out of an app", async () => {
    const files = await generate({
      addons: ["auth-admin"],
      extraApps: adminApp,
      userRoles: [{ name: "admin" }, { name: "user", apps: ["web"] }],
    });

    expect(permissions(files)).toContain('export const APPS = ["web", "admin"] as const');
    expect(files.get("packages/auth/src/app-access.ts") ?? "").toContain(
      "export function appAccess",
    );
    expect(files.get("packages/auth/src/index.ts") ?? "").toContain("appAccess({");
    expect(files.get("apps/server/.env") ?? "").toMatch(
      /^APP_ORIGINS=admin=http:\/\/localhost:\d+$/m,
    );
  });

  it("skips the app check when every user type can use every app", async () => {
    const files = await generate({
      addons: ["auth-admin"],
      extraApps: adminApp,
      userRoles: [{ name: "admin" }, { name: "user" }],
    });

    expect(files.has("packages/auth/src/app-access.ts")).toBe(false);
    expect(files.get("apps/server/.env") ?? "").not.toContain("APP_ORIGINS");
  });

  it("scopes tenant tables with Postgres row-level security", async () => {
    const files = await generate({
      database: "postgres",
      addons: ["auth-organization"],
      rls: true,
    });

    expect(files.get("packages/db/src/tenant.ts") ?? "").toContain("export function tenantTable");
    expect(files.get("packages/db/src/tenant.ts") ?? "").toContain("set local role ${TENANT_ROLE}");
    // Scripts and app entries load .env files; package sources (exported through `./*`) must not.
    const sourcesLoadingEnv = [...files]
      .filter(
        ([path, content]) => /^packages\/[^/]+\/src\//.test(path) && /from "dotenv"/.test(content),
      )
      .map(([path]) => path);
    expect(sourcesLoadingEnv).toEqual([]);
    expect(files.get("packages/api/src/index.ts") ?? "").toContain(
      "withTenant(ctx.db, organizationId",
    );

    const db = JSON.parse(files.get("packages/db/package.json") ?? "{}");
    expect(db.scripts["db:rls"]).toBe("tsx scripts/rls-setup.ts");
    expect(db.scripts["db:push"]).toEndWith("&& tsx scripts/rls-setup.ts");
    expect(db.scripts["db:migrate"]).toEndWith("&& tsx scripts/rls-setup.ts");
    expect(Object.keys(db.devDependencies)).toContain("tsx");
  });

  it("connects the app as its own login, apart from the owner that runs migrations", async () => {
    const files = await generate({
      database: "postgres",
      addons: ["auth-organization", "env-check"],
      rls: true,
    });

    const env = parseEnv(files.get("apps/server/.env") ?? "");
    const owner = new URL(env.DATABASE_OWNER_URL ?? "");
    const login = new URL(env.DATABASE_URL ?? "");
    expect(owner.username).toBe("postgres");
    expect(login.username).toBe("postgres_server");
    expect(login.password.length).toBeGreaterThanOrEqual(24);
    expect(`${login.host}${login.pathname}`).toBe(`${owner.host}${owner.pathname}`);
    expect(parseEnv(files.get("apps/server/.env.example") ?? "")).toMatchObject({
      DATABASE_OWNER_URL: "",
      DATABASE_URL: "",
    });
    // The deployed server never needs the owner's credentials.
    expect(files.get("apps/server/src/env.schema.ts") ?? "").toContain(
      "DATABASE_OWNER_URL: z.string().min(1).optional(),",
    );
    // Each clone gets its own login password; the generated one is never shipped in the script.
    expect(files.get("scripts/bootstrap.ts") ?? "").not.toContain(login.password);

    expect(files.get("packages/db/drizzle.config.ts") ?? "").toContain(
      "process.env.DATABASE_OWNER_URL",
    );
    const db = JSON.parse(files.get("packages/db/package.json") ?? "{}");
    // The policies name the roles, so they exist before the schema; new tables get grants after.
    expect(db.scripts["db:push"]).toBe(
      "tsx scripts/rls-setup.ts && drizzle-kit push && tsx scripts/rls-setup.ts",
    );

    const setup = files.get("packages/db/scripts/rls-setup.ts") ?? "";
    expect(setup).toContain("process.env.DATABASE_OWNER_URL");
    for (const clause of [
      "NOSUPERUSER NOBYPASSRLS NOINHERIT",
      "WITH INHERIT FALSE, SET TRUE",
      "FORCE ROW LEVEL SECURITY",
    ]) {
      expect(setup).toContain(clause);
    }
    const tenant = files.get("packages/db/src/tenant.ts") ?? "";
    expect(tenant).toContain('export const SYSTEM_ROLE = "app_system"');
    expect(tenant).toContain("export function withSystem<T>(");
  });

  it("gives each web app its own sign-in when sessions are separate", async () => {
    const files = await generate({ extraApps: adminApp, separateSessions: true });

    const auth = files.get("packages/auth/src/index.ts") ?? "";
    // Each app's instance: its own routes, cookie names, signing secret and trusted origin.
    expect(auth).toContain('basePath: app === undefined ? "/api/auth" : `/api/${app.name}-auth`,');
    expect(auth).toContain("cookiePrefix: app?.name,");
    expect(auth).toContain(
      "secret: app === undefined ? env.BETTER_AUTH_SECRET : appSecret(env.BETTER_AUTH_SECRET, app.name),",
    );
    const services = files.get("apps/server/src/services.ts") ?? "";
    expect(services).toContain("export function authFor(headers: Headers)");
    expect(files.get("apps/server/src/index.ts") ?? "").toContain(
      "for (const appSignIn of appAuths)",
    );
    expect(files.get("apps/server/src/context.ts") ?? "").toContain(
      "authFor(context.req.raw.headers).api.getSession(",
    );
    // The extra app's client talks to its own instance; the first web app keeps /api/auth.
    expect(files.get("apps/admin/src/lib/auth-client.ts") ?? "").toContain(
      'basePath: "/api/admin-auth",',
    );
    expect(files.get("apps/web/src/lib/auth-client.ts") ?? "").not.toContain("basePath");
    expect(files.get("apps/server/.env") ?? "").toMatch(
      /^APP_ORIGINS=admin=http:\/\/localhost:\d+$/m,
    );
    const config = {
      ...baseConfig,
      projectDir: "/virtual",
      relativePath: ".",
      extraApps: adminApp,
      separateSessions: true,
      emailRenderer: "none",
      emailDeploy: "none",
      i18n: "none",
    } satisfies Partial<ProjectConfig>;
    expect(generateReproducibleCommand(config as ProjectConfig)).toContain("--separate-sessions");
  });

  it("keeps one sign-in for every app by default", async () => {
    const files = await generate({ extraApps: adminApp });

    expect(files.get("apps/admin/src/lib/auth-client.ts") ?? "").not.toContain("basePath");
    expect(files.get("apps/server/src/services.ts") ?? "").not.toContain("authFor");
  });

  it("uses Neon's pooled driver, which has transactions, for row-level security", async () => {
    const withRls = await generate({
      database: "postgres",
      dbSetup: "neon",
      addons: ["auth-organization"],
      rls: true,
    });
    const withoutRls = await generate({
      database: "postgres",
      dbSetup: "neon",
      addons: ["auth-organization"],
    });

    expect(withRls.get("packages/db/src/index.ts") ?? "").toContain("drizzle-orm/neon-serverless");
    expect(withoutRls.get("packages/db/src/index.ts") ?? "").toContain("drizzle-orm/neon-http");
  });

  it("leaves Postgres without row-level security by default", async () => {
    const files = await generate({ database: "postgres", addons: ["auth-organization"] });

    expect(files.has("packages/db/src/tenant.ts")).toBe(false);
    expect(
      JSON.parse(files.get("packages/db/package.json") ?? "{}").scripts["db:rls"],
    ).toBeUndefined();
  });

  it.each([
    [{ rls: true }, "Drizzle with Postgres"],
    [{ separateSessions: true }, "needs a second web app"],
    [
      {
        separateSessions: true,
        backend: "express",
        runtime: "node",
        extraApps: [{ kind: "frontend", name: "admin", frontend: "tanstack-router" }],
      },
      "Hono server",
    ],
    [{ database: "postgres", rls: true, addons: ["auth-admin"] }, "auth-organization"],
    [
      { addons: ["auth-admin"], userRoles: [{ name: "user" }, { name: "vendor" }] },
      'Include "admin"',
    ],
    [
      {
        addons: ["auth-admin"],
        userRoles: [{ name: "admin" }, { name: "user", apps: ["mobile"] }],
      },
      'no client app named "mobile"',
    ],
  ] as const)("rejects %p", async (overrides, message) => {
    expect(await generateError(overrides as Partial<CreateOptions>)).toContain(message);
  });
});
