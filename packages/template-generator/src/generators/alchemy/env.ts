import type { ProjectConfig } from "@better-t-stack/types";
import {
  getPaymentProvider,
  getSentryServerSetup,
  isPaymentProvider,
  usesGoogleGenerativeAI,
} from "@better-t-stack/types";

import { activeAddons, addonBindings, addonEnv } from "./addons";
import type { AlchemyDeploymentPlan, DeployedWebFramework } from "./plan";

/** Optional env vars that switch a payment provider out of its sandbox/test default. */
const PAYMENT_MODE_ENV = new Map<ProjectConfig["payments"], string>([
  ["polar", "POLAR_SERVER"],
  ["dodo", "DODO_PAYMENTS_ENVIRONMENT"],
  ["creem", "CREEM_TEST_MODE"],
]);

function paymentModeEntries(payments: ProjectConfig["payments"]): string[] {
  const key = PAYMENT_MODE_ENV.get(payments);
  return key ? [optionalStringEntry(key)] : [];
}

function providerEnvEntries(payments: ProjectConfig["payments"]): string[] {
  if (!isPaymentProvider(payments) || payments === "polar") return paymentModeEntries(payments);
  return [...providerSecretEntries(payments), ...paymentModeEntries(payments)];
}

function providerSecretEntries(payments: ProjectConfig["payments"]): string[] {
  if (!isPaymentProvider(payments)) return [];
  return getPaymentProvider(payments).env.map((entry) => {
    const accessor = /(SECRET|TOKEN|PASSWORD|API_KEY)/i.test(entry.key) ? "Redacted" : "String";
    return `${entry.key}: Config.${accessor}("${entry.key}"),`;
  });
}

/** An optional binding: deploys keep working while the value is unset. */
function optionalStringEntry(key: string): string {
  return `${key}: Config.String("${key}").pipe(Config.withDefault("")),`;
}

/**
 * The Sentry DSN the Worker entry reads at runtime. Next.js and Nuxt read it from
 * the Worker's bindings; the other frameworks inline the public DSN at build time.
 */
function sentryWebBindingEntries(
  plan: AlchemyDeploymentPlan,
  framework: DeployedWebFramework,
): string[] {
  if (!plan.config.addons.includes("sentry")) return [];
  if (framework === "next") return [optionalStringEntry("NEXT_PUBLIC_SENTRY_DSN")];
  if (framework === "nuxt") return [optionalStringEntry("NUXT_PUBLIC_SENTRY_DSN")];
  return [];
}

function addonRuntimeEntries(plan: AlchemyDeploymentPlan): string[] {
  if (activeAddons(plan).length === 0) return [];
  return [...addonBindings(plan), ...addonEnv(plan)];
}

export function databaseBindingEntries(plan: AlchemyDeploymentPlan): string[] {
  const { config } = plan;

  if (config.dbSetup === "d1") return ["DB: db,"];
  if (plan.hasAlchemyManagedDatabase) return ["...databaseBindings,"];
  if (config.database === "mysql" && config.orm === "drizzle" && config.dbSetup === "planetscale") {
    return [
      'DATABASE_HOST: Config.String("DATABASE_HOST"),',
      'DATABASE_USERNAME: Config.String("DATABASE_USERNAME"),',
      'DATABASE_PASSWORD: Config.Redacted("DATABASE_PASSWORD"),',
    ];
  }
  if (config.database !== "none") return ['DATABASE_URL: Config.Redacted("DATABASE_URL"),'];
  return [];
}

function commonRuntimeEntries(plan: AlchemyDeploymentPlan, includeCorsOrigin = true): string[] {
  const { auth, dbSetup, payments } = plan.config;
  const entries = [...databaseBindingEntries(plan), ...addonRuntimeEntries(plan)];

  if (includeCorsOrigin) {
    entries.push('CORS_ORIGIN: Config.String("CORS_ORIGIN"),');
  }

  if (auth === "better-auth") {
    entries.push(
      'BETTER_AUTH_SECRET: Config.Redacted("BETTER_AUTH_SECRET"),',
      "BETTER_AUTH_URL: Cloudflare.Worker.URL,",
    );
  }
  if (usesGoogleGenerativeAI(plan.config)) {
    entries.push('GOOGLE_GENERATIVE_AI_API_KEY: Config.Redacted("GOOGLE_GENERATIVE_AI_API_KEY"),');
  }
  if (payments === "polar") {
    entries.push(
      'POLAR_ACCESS_TOKEN: Config.Redacted("POLAR_ACCESS_TOKEN"),',
      'POLAR_SUCCESS_URL: Config.String("POLAR_SUCCESS_URL"),',
    );
  }
  entries.push(...providerEnvEntries(payments));
  if (dbSetup === "turso") {
    entries.push('DATABASE_AUTH_TOKEN: Config.Redacted("DATABASE_AUTH_TOKEN"),');
  }
  if (plan.hasAxiomServerRuntime) {
    entries.push("...observabilityBindings,");
  }
  if (plan.hasTurnstileServerRuntime) {
    entries.push("...turnstileSecretBindings,");
  }
  if (auth === "better-auth" && plan.config.addons.includes("recaptcha")) {
    entries.push('RECAPTCHA_SECRET_KEY: Config.Redacted("RECAPTCHA_SECRET_KEY"),');
  }

  return entries;
}

export function cloudflareServerEnvEntries(plan: AlchemyDeploymentPlan): string[] {
  const { api, auth, backend } = plan.config;
  const entries = commonRuntimeEntries(plan);

  if (plan.emailCloudflare && backend !== "self") {
    entries.push("EMAIL: emailBinding,");
  }

  if (auth === "clerk") {
    const insertAt = entries.findIndex(
      (entry) => entry.startsWith("GOOGLE_") || entry.startsWith("POLAR_"),
    );
    const clerkEntries = ['CLERK_SECRET_KEY: Config.Redacted("CLERK_SECRET_KEY"),'];
    if (api !== "none" && ["self", "hono", "elysia", "nitro"].includes(backend)) {
      clerkEntries.push('CLERK_PUBLISHABLE_KEY: Config.String("CLERK_PUBLISHABLE_KEY"),');
    }
    entries.splice(insertAt === -1 ? entries.length : insertAt, 0, ...clerkEntries);
  }

  if (getSentryServerSetup(plan.config) === "cloudflare") {
    entries.push(optionalStringEntry("SENTRY_DSN"));
  }

  return entries;
}

export function prismaServerEnvEntries(plan: AlchemyDeploymentPlan): string[] {
  const { api, auth, backend, dbSetup, payments } = plan.config;
  const entries = ["...resolvedDatabaseEnv,", 'CORS_ORIGIN: Config.String("CORS_ORIGIN"),'];
  entries.push(...addonRuntimeEntries(plan));

  if (auth === "better-auth") {
    entries.push(
      'BETTER_AUTH_SECRET: Config.Redacted("BETTER_AUTH_SECRET"),',
      'BETTER_AUTH_URL: Config.String("BETTER_AUTH_URL"),',
    );
  }
  if (auth === "clerk") {
    entries.push('CLERK_SECRET_KEY: Config.Redacted("CLERK_SECRET_KEY"),');
    if (
      ["express", "fastify"].includes(backend) ||
      (api !== "none" && ["hono", "elysia", "nitro"].includes(backend))
    ) {
      entries.push('CLERK_PUBLISHABLE_KEY: Config.String("CLERK_PUBLISHABLE_KEY"),');
    }
  }
  if (usesGoogleGenerativeAI(plan.config)) {
    entries.push('GOOGLE_GENERATIVE_AI_API_KEY: Config.Redacted("GOOGLE_GENERATIVE_AI_API_KEY"),');
  }
  if (payments === "polar") {
    entries.push(
      'POLAR_ACCESS_TOKEN: Config.Redacted("POLAR_ACCESS_TOKEN"),',
      'POLAR_SUCCESS_URL: Config.String("POLAR_SUCCESS_URL"),',
    );
  }
  entries.push(...providerEnvEntries(payments));
  if (dbSetup === "turso") {
    entries.push('DATABASE_AUTH_TOKEN: Config.Redacted("DATABASE_AUTH_TOKEN"),');
  }
  if (plan.hasAxiomServerRuntime) {
    entries.push("...resolvedObservabilityEnv,");
  }

  return entries;
}

function neonDatabaseEntries(plan: AlchemyDeploymentPlan): string[] {
  const database = plan.managedDatabase;
  if (database.kind === "planetscale-mysql" && database.orm === "drizzle") {
    return databaseBindingEntries(plan);
  }
  // Neon injects DATABASE_URL for same-branch databases; Functions reject overriding it.
  return [];
}

export function neonServerEnvEntries(plan: AlchemyDeploymentPlan): string[] {
  const { api, auth, backend, dbSetup, payments } = plan.config;
  const entries = [...neonDatabaseEntries(plan), ...addonRuntimeEntries(plan)];

  entries.push('CORS_ORIGIN: Config.String("CORS_ORIGIN"),');

  if (auth === "better-auth") {
    entries.push(
      'BETTER_AUTH_SECRET: Config.Redacted("BETTER_AUTH_SECRET"),',
      'BETTER_AUTH_URL: Config.String("BETTER_AUTH_URL"),',
    );
  }
  if (auth === "clerk") {
    entries.push('CLERK_SECRET_KEY: Config.Redacted("CLERK_SECRET_KEY"),');
    if (
      ["express", "fastify"].includes(backend) ||
      (api !== "none" && ["hono", "elysia"].includes(backend))
    ) {
      entries.push('CLERK_PUBLISHABLE_KEY: Config.String("CLERK_PUBLISHABLE_KEY"),');
    }
  }
  if (usesGoogleGenerativeAI(plan.config)) {
    entries.push('GOOGLE_GENERATIVE_AI_API_KEY: Config.Redacted("GOOGLE_GENERATIVE_AI_API_KEY"),');
  }
  if (payments === "polar") {
    entries.push(
      'POLAR_ACCESS_TOKEN: Config.Redacted("POLAR_ACCESS_TOKEN"),',
      'POLAR_SUCCESS_URL: Config.String("POLAR_SUCCESS_URL"),',
      optionalStringEntry("POLAR_SERVER"),
    );
  }
  if (dbSetup === "turso") {
    entries.push('DATABASE_AUTH_TOKEN: Config.Redacted("DATABASE_AUTH_TOKEN"),');
  }
  if (plan.hasAxiomServerRuntime) {
    entries.push("...resolvedObservabilityEnv,");
  }

  return entries;
}

export function selfCloudflareWebEnvEntries(
  plan: AlchemyDeploymentPlan,
  framework: DeployedWebFramework,
): string[] {
  const { api, auth } = plan.config;
  const entries: string[] = [];

  if (framework === "next") entries.push("IMAGES: Cloudflare.Images.Images(),");
  if (framework === "astro") {
    entries.push(
      'SESSION: Cloudflare.KV.Namespace("session"),',
      "IMAGES: Cloudflare.Images.Images(),",
    );
  }

  entries.push(...commonRuntimeEntries(plan, false));
  if (plan.emailCloudflare) {
    entries.push("EMAIL: emailBinding,");
  }
  if (plan.hasAxiomWebRuntime) {
    entries.push("...observabilityBindings,");
  }
  if (plan.hasTurnstileWebRuntime) {
    entries.push("...turnstileSitekeyBindings,");
  }
  entries.push(...sentryWebBindingEntries(plan, framework));

  if (auth === "clerk" && ["next", "solid", "tanstack-start"].includes(framework)) {
    entries.push("CORS_ORIGIN: Cloudflare.Worker.URL,");
    const insertAt = entries.findIndex(
      (entry) => entry.startsWith("GOOGLE_") || entry.startsWith("POLAR_"),
    );
    const clerkEntries = ['CLERK_SECRET_KEY: Config.Redacted("CLERK_SECRET_KEY"),'];
    if (api !== "none") {
      clerkEntries.push('CLERK_PUBLISHABLE_KEY: Config.String("CLERK_PUBLISHABLE_KEY"),');
    }
    clerkEntries.push(
      framework === "next"
        ? 'NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: Config.String("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"),'
        : 'VITE_CLERK_PUBLISHABLE_KEY: Config.String("VITE_CLERK_PUBLISHABLE_KEY"),',
    );
    entries.splice(insertAt === -1 ? entries.length : insertAt, 0, ...clerkEntries);
  }

  return entries;
}

function prismaPublicEnvEntries(
  plan: AlchemyDeploymentPlan,
  framework: DeployedWebFramework,
): string[] {
  const { auth, backend } = plan.config;
  const deployedUrl = plan.server.target === "none" ? undefined : "deployedServer.url";
  const entries: string[] = [];

  if (framework === "next") {
    if (backend === "convex") {
      entries.push('NEXT_PUBLIC_CONVEX_URL: Config.String("NEXT_PUBLIC_CONVEX_URL"),');
      if (auth === "better-auth") {
        entries.push('NEXT_PUBLIC_CONVEX_SITE_URL: Config.String("NEXT_PUBLIC_CONVEX_SITE_URL"),');
      }
    } else if (backend !== "self" && backend !== "none") {
      entries.push(
        `NEXT_PUBLIC_SERVER_URL: ${deployedUrl ?? 'Config.String("NEXT_PUBLIC_SERVER_URL")'},`,
      );
    }
    if (auth === "clerk") {
      entries.push(
        'NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: Config.String("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"),',
      );
    }
    return entries;
  }

  if (framework === "nuxt") {
    if (backend === "convex") {
      entries.push('NUXT_PUBLIC_CONVEX_URL: Config.String("NUXT_PUBLIC_CONVEX_URL"),');
      if (auth === "better-auth") {
        entries.push('NUXT_PUBLIC_CONVEX_SITE_URL: Config.String("NUXT_PUBLIC_CONVEX_SITE_URL"),');
      }
    } else if (backend !== "self" && backend !== "none") {
      entries.push(
        `NUXT_PUBLIC_SERVER_URL: ${deployedUrl ?? 'Config.String("NUXT_PUBLIC_SERVER_URL")'},`,
      );
    }
    return entries;
  }

  if (framework === "astro" || framework === "svelte") {
    if (backend === "convex") {
      entries.push('PUBLIC_CONVEX_URL: Config.String("PUBLIC_CONVEX_URL"),');
    } else if (backend !== "self" && backend !== "none") {
      entries.push(`PUBLIC_SERVER_URL: ${deployedUrl ?? 'Config.String("PUBLIC_SERVER_URL")'},`);
    }
    return entries;
  }

  if (backend === "convex") {
    entries.push('VITE_CONVEX_URL: Config.String("VITE_CONVEX_URL"),');
    if (auth === "better-auth") {
      entries.push('VITE_CONVEX_SITE_URL: Config.String("VITE_CONVEX_SITE_URL"),');
    }
  } else if (backend !== "self" && backend !== "none") {
    entries.push(`VITE_SERVER_URL: ${deployedUrl ?? 'Config.String("VITE_SERVER_URL")'},`);
  }
  if (auth === "clerk") {
    entries.push('VITE_CLERK_PUBLISHABLE_KEY: Config.String("VITE_CLERK_PUBLISHABLE_KEY"),');
  }
  return entries;
}

export function prismaWebEnvEntries(
  plan: AlchemyDeploymentPlan,
  framework: DeployedWebFramework,
): string[] {
  const { api, auth, dbSetup, payments } = plan.config;
  const entries: string[] = plan.config.addons.includes("varlock")
    ? [
        // Next.js builds freeze the env, encrypted with this key; Alchemy keeps the generated key in state.
        framework === "next"
          ? '_VARLOCK_ENV_KEY: yield* Alchemy.makeRandom("varlock-env-key"),'
          : "...(process.env._VARLOCK_ENV_KEY ? { _VARLOCK_ENV_KEY: Redacted.make(process.env._VARLOCK_ENV_KEY) } : {}),",
      ]
    : [];

  if (plan.web.target !== "none" && plan.web.topology === "self") {
    entries.push("...resolvedDatabaseEnv,");
    if (auth === "better-auth") {
      entries.push(
        'BETTER_AUTH_SECRET: Config.Redacted("BETTER_AUTH_SECRET"),',
        'BETTER_AUTH_URL: Config.String("BETTER_AUTH_URL"),',
      );
    }
    if (auth === "clerk") {
      entries.push('CLERK_SECRET_KEY: Config.Redacted("CLERK_SECRET_KEY"),');
      if (api !== "none") {
        entries.push('CLERK_PUBLISHABLE_KEY: Config.String("CLERK_PUBLISHABLE_KEY"),');
      }
    }
    if (usesGoogleGenerativeAI(plan.config)) {
      entries.push(
        'GOOGLE_GENERATIVE_AI_API_KEY: Config.Redacted("GOOGLE_GENERATIVE_AI_API_KEY"),',
      );
    }
    if (payments === "polar") {
      entries.push(
        'POLAR_ACCESS_TOKEN: Config.Redacted("POLAR_ACCESS_TOKEN"),',
        'POLAR_SUCCESS_URL: Config.String("POLAR_SUCCESS_URL"),',
      );
    }
    entries.push(...providerEnvEntries(payments));
    if (dbSetup === "turso") {
      entries.push('DATABASE_AUTH_TOKEN: Config.Redacted("DATABASE_AUTH_TOKEN"),');
    }
    if (plan.hasAxiomWebRuntime) {
      entries.push("...resolvedObservabilityEnv,");
    }
  }

  entries.push(...addonRuntimeEntries(plan));
  entries.push(...prismaPublicEnvEntries(plan, framework));
  return entries;
}

function awsRuntimeEntries(plan: AlchemyDeploymentPlan, includeCorsOrigin: boolean): string[] {
  const { auth, dbSetup, payments } = plan.config;
  const entries: string[] = [];

  if (includeCorsOrigin) {
    entries.push("CORS_ORIGIN: process.env.CORS_ORIGIN!,");
  }
  if (auth === "better-auth") {
    entries.push(
      "BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET!,",
      "BETTER_AUTH_URL: process.env.BETTER_AUTH_URL!,",
    );
  }
  if (usesGoogleGenerativeAI(plan.config)) {
    entries.push("GOOGLE_GENERATIVE_AI_API_KEY: process.env.GOOGLE_GENERATIVE_AI_API_KEY!,");
  }
  if (payments === "polar") {
    entries.push(
      "POLAR_ACCESS_TOKEN: process.env.POLAR_ACCESS_TOKEN!,",
      "POLAR_SUCCESS_URL: process.env.POLAR_SUCCESS_URL!,",
      'POLAR_SERVER: process.env.POLAR_SERVER ?? "",',
    );
  }
  if (dbSetup === "turso") {
    entries.push("DATABASE_AUTH_TOKEN: process.env.DATABASE_AUTH_TOKEN!,");
  }
  entries.push(...addonRuntimeEntries(plan));

  return entries;
}

export function awsServerEnvEntries(plan: AlchemyDeploymentPlan): string[] {
  const { api, auth, backend } = plan.config;
  const entries = awsRuntimeEntries(plan, true);

  if (auth === "clerk") {
    entries.push("CLERK_SECRET_KEY: process.env.CLERK_SECRET_KEY!,");
    if (
      ["express", "fastify"].includes(backend) ||
      (api !== "none" && ["hono", "elysia"].includes(backend))
    ) {
      entries.push("CLERK_PUBLISHABLE_KEY: process.env.CLERK_PUBLISHABLE_KEY!,");
    }
  }
  if (plan.hasAxiomServerRuntime) {
    entries.push("...resolvedObservabilityEnv,");
  }

  return entries;
}

function awsServerUrlExpression(plan: AlchemyDeploymentPlan): string | undefined {
  if (plan.server.target === "none") return undefined;
  if (plan.server.target === "aws" && plan.server.compute === "lambda") {
    return "serverWorker.functionUrl.as<string>()";
  }
  return "serverWorker.url.as<string>()";
}

export function awsWebEnvEntries(
  plan: AlchemyDeploymentPlan,
  framework: DeployedWebFramework,
): string[] {
  const { auth, backend } = plan.config;
  const serverValue = awsServerUrlExpression(plan);
  const entries: string[] = [];

  if (plan.hasAxiomWebRuntime) {
    entries.push("...resolvedObservabilityEnv,");
  }

  if (framework === "astro") {
    if (backend !== "none") {
      entries.push(
        `PUBLIC_SERVER_URL: ${serverValue ?? "process.env.PUBLIC_SERVER_URL as string"},`,
      );
    }
    return entries;
  }

  const prefix =
    framework === "next"
      ? "NEXT_PUBLIC"
      : framework === "nuxt"
        ? "NUXT_PUBLIC"
        : framework === "svelte"
          ? "PUBLIC"
          : "VITE";
  if (backend === "convex") {
    entries.push(`${prefix}_CONVEX_URL: process.env.${prefix}_CONVEX_URL!,`);
    if (auth === "better-auth") {
      entries.push(`${prefix}_CONVEX_SITE_URL: process.env.${prefix}_CONVEX_SITE_URL!,`);
    }
  } else if (backend !== "none") {
    entries.push(
      `${prefix}_SERVER_URL: ${serverValue ?? `process.env.${prefix}_SERVER_URL as string`},`,
    );
  }

  if (auth === "clerk" && ["next", "tanstack-start", "react-router"].includes(framework)) {
    entries.push("CLERK_SECRET_KEY: process.env.CLERK_SECRET_KEY!,");
    entries.push(
      framework === "next"
        ? "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY!,"
        : "VITE_CLERK_PUBLISHABLE_KEY: process.env.VITE_CLERK_PUBLISHABLE_KEY!,",
    );
  }

  return entries;
}

export function selfAwsWebEnvEntries(
  plan: AlchemyDeploymentPlan,
  framework: DeployedWebFramework,
): string[] {
  const { api, auth } = plan.config;
  const entries = awsRuntimeEntries(plan, false);

  if (auth === "clerk" && ["next", "solid", "tanstack-start"].includes(framework)) {
    entries.push(
      "CLERK_SECRET_KEY: process.env.CLERK_SECRET_KEY!,",
      "CORS_ORIGIN: process.env.CORS_ORIGIN!,",
    );
    if (api !== "none") {
      entries.push("CLERK_PUBLISHABLE_KEY: process.env.CLERK_PUBLISHABLE_KEY!,");
    }
    entries.push(
      framework === "next"
        ? "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY!,"
        : "VITE_CLERK_PUBLISHABLE_KEY: process.env.VITE_CLERK_PUBLISHABLE_KEY!,",
    );
  }
  if (plan.hasAxiomWebRuntime) {
    entries.push("...resolvedObservabilityEnv,");
  }

  return entries;
}

export function splitCloudflareWebEnvEntries(
  plan: AlchemyDeploymentPlan,
  framework: DeployedWebFramework,
): string[] {
  const { auth, backend } = plan.config;
  const serverValue = plan.server.target === "none" ? undefined : "serverWorker.url.as<string>()";
  const entries: string[] = [];

  if (plan.hasAxiomWebRuntime) {
    entries.push("...observabilityBindings,");
  }
  if (plan.hasTurnstileWebRuntime) {
    entries.push("...turnstileSitekeyBindings,");
  }
  entries.push(...sentryWebBindingEntries(plan, framework));

  if (framework === "next") entries.push("IMAGES: Cloudflare.Images.Images(),");
  if (framework === "astro") {
    entries.push(
      'SESSION: Cloudflare.KV.Namespace("session"),',
      "IMAGES: Cloudflare.Images.Images(),",
      ...(backend === "none"
        ? []
        : [`PUBLIC_SERVER_URL: ${serverValue ?? 'Config.String("PUBLIC_SERVER_URL")'},`]),
    );
    return entries;
  }

  const prefix =
    framework === "next"
      ? "NEXT_PUBLIC"
      : framework === "nuxt"
        ? "NUXT_PUBLIC"
        : framework === "svelte"
          ? "PUBLIC"
          : "VITE";
  if (backend === "convex") {
    entries.push(`${prefix}_CONVEX_URL: Config.String("${prefix}_CONVEX_URL"),`);
    if (auth === "better-auth") {
      entries.push(`${prefix}_CONVEX_SITE_URL: Config.String("${prefix}_CONVEX_SITE_URL"),`);
    }
  } else if (backend !== "none") {
    entries.push(
      `${prefix}_SERVER_URL: ${serverValue ?? `Config.String("${prefix}_SERVER_URL")`},`,
    );
  }

  if (auth === "clerk" && ["next", "tanstack-start", "react-router"].includes(framework)) {
    entries.push('CLERK_SECRET_KEY: Config.Redacted("CLERK_SECRET_KEY"),');
    entries.push(
      framework === "next"
        ? 'NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: Config.String("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"),'
        : 'VITE_CLERK_PUBLISHABLE_KEY: Config.String("VITE_CLERK_PUBLISHABLE_KEY"),',
    );
  }

  return entries;
}
