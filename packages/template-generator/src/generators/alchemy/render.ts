import type { ProjectConfig } from "@better-t-stack/types";

import type { VirtualFileSystem } from "../../core/virtual-fs";
import {
  hasAddonRenderers,
  writeAddonImports,
  writeAddonResources,
  writeAddonStackResources,
} from "./addons";
import { writeAwsNetworkResources } from "./aws";
import { writeDatabaseResources } from "./database";
import { writeEmailResources } from "./email";
import { writeObservabilityResources } from "./observability";
import {
  ALCHEMY_PROVIDER_PACKAGES,
  createAlchemyDeploymentPlan,
  getAlchemyProviders,
  type AlchemyDeploymentPlan,
} from "./plan";
import { writeServerResource } from "./server";
import { writeTurnstileResources } from "./turnstile";
import { writeExportedWebResource, writeStackWebResource } from "./web";
import { createAlchemyWriter, writeObject, type AlchemyWriter } from "./writer";

function databaseProvidersUseCommand(plan: AlchemyDeploymentPlan): boolean {
  if (plan.managedDatabase.kind === "aurora") return true;
  return (
    (plan.server.target === "cloudflare" && plan.config.backend === "nitro") ||
    plan.managedDatabase.kind === "prisma-postgres" ||
    (plan.managedDatabase.kind !== "none" && plan.managedDatabase.orm === "prisma")
  );
}

function usesCommand(plan: AlchemyDeploymentPlan): boolean {
  return (
    databaseProvidersUseCommand(plan) ||
    plan.hasAwsSolidWeb ||
    plan.needsStandaloneServerDev ||
    plan.needsStandaloneWebDev ||
    plan.hasAxiomVercelRuntime
  );
}

function usesOutput(plan: AlchemyDeploymentPlan): boolean {
  const database = plan.managedDatabase;
  return (
    plan.hasAwsSolidWeb ||
    (plan.server.target === "cloudflare" && plan.config.backend === "nitro") ||
    database.kind === "neon" ||
    database.kind === "prisma-postgres" ||
    database.kind === "aurora" ||
    (database.kind === "planetscale-mysql" && database.orm === "prisma")
  );
}

function usesRedacted(plan: AlchemyDeploymentPlan): boolean {
  const database = plan.managedDatabase;
  return (
    (plan.config.addons.includes("varlock") &&
      plan.web.target === "prisma" &&
      plan.web.framework !== "next") ||
    database.kind === "neon" ||
    database.kind === "aurora" ||
    (database.kind === "planetscale-mysql" && database.orm === "prisma")
  );
}

function usesRandom(plan: AlchemyDeploymentPlan): boolean {
  return (
    plan.config.addons.includes("varlock") &&
    plan.web.target === "prisma" &&
    plan.web.framework === "next"
  );
}

function providerLayers(plan: AlchemyDeploymentPlan): string[] {
  const layers: string[] = [];
  if (plan.hasCloudflare) layers.push("Cloudflare.providers()");
  if (plan.hasAws && !plan.hasAwsNetwork) layers.push("AWS.providers()");
  if (plan.hasNeonServer && plan.managedDatabase.kind !== "neon") layers.push("Neon.providers()");
  if (plan.hasAlchemyManagedDatabase || plan.hasPrismaDeploy) layers.push("databaseProviders");
  if (plan.hasAxiom) layers.push("Axiom.providers()");
  if (plan.hasAwsSolidWeb && !databaseProvidersUseCommand(plan)) {
    layers.push("Command.providers()");
  }
  if (usesRandom(plan)) layers.push("Alchemy.RandomProvider()");
  if (plan.emailSes) layers.push("AWS.providers()");
  if (
    (plan.needsStandaloneServerDev || plan.needsStandaloneWebDev || plan.hasAxiomVercelRuntime) &&
    !databaseProvidersUseCommand(plan)
  ) {
    layers.push("Command.providers()");
  }
  return layers;
}

function usesLayer(plan: AlchemyDeploymentPlan): boolean {
  return plan.hasAlchemyManagedDatabase || providerLayers(plan).length > 1;
}

function writeImports(writer: AlchemyWriter, plan: AlchemyDeploymentPlan): void {
  writer.writeLine('import * as Alchemy from "alchemy";');
  if (plan.managedDatabase.kind === "aurora") {
    writer.writeLine('import { randomBytes } from "node:crypto";');
  }
  if (usesCommand(plan)) writer.writeLine('import * as Command from "alchemy/Command";');
  if (usesOutput(plan)) writer.writeLine('import * as Output from "alchemy/Output";');
  if (plan.server.target === "aws" && plan.server.compute === "lambda") {
    writer.writeLine('import * as Duration from "effect/Duration";');
  } else if (plan.hasAwsSolidWeb) {
    writer.writeLine('import * as Duration from "effect/Duration";');
  }
  for (const provider of getAlchemyProviders(plan)) {
    writer.writeLine(`import * as ${provider} from "${ALCHEMY_PROVIDER_PACKAGES[provider]}";`);
  }
  writer.writeLine('import * as Config from "effect/Config";');
  writer.writeLine('import * as Effect from "effect/Effect";');
  if (usesLayer(plan)) writer.writeLine('import * as Layer from "effect/Layer";');
  if (usesRedacted(plan)) writer.writeLine('import * as Redacted from "effect/Redacted";');
  writeAddonImports(writer, plan);
  if (plan.config.addons.includes("varlock")) {
    writer.writeLine('import "varlock/auto-load";');
  } else {
    writer.writeLine('import { config as loadEnv } from "dotenv";');
    writer.blankLine();
    writer.writeLine(
      'loadEnv({ path: [".env.local", ".env", "../../apps/server/.env.local", "../../apps/server/.env", "../../apps/web/.env.local", "../../apps/web/.env"], quiet: true });',
    );
  }
}

function writeStackOptions(writer: AlchemyWriter, plan: AlchemyDeploymentPlan): void {
  const layers = providerLayers(plan);
  writeObject(
    writer,
    "{",
    () => {
      if (layers.length === 1) {
        writer.writeLine(`providers: ${layers[0]},`);
      } else {
        writer.writeLine(`providers: Layer.mergeAll(${layers.join(", ")}),`);
      }
      writer.writeLine(
        plan.hasAws
          ? "state: AWS.state(),"
          : plan.hasCloudflare
            ? "state: Cloudflare.state(),"
            : plan.emailSes
              ? "state: AWS.state(),"
              : "state: Alchemy.localState(),",
      );
    },
    "},",
  );
}

function writeStandaloneDevResources(writer: AlchemyWriter, plan: AlchemyDeploymentPlan): void {
  if (!plan.needsStandaloneServerDev && !plan.needsStandaloneWebDev) return;

  if (plan.needsStandaloneServerDev) {
    writeObject(
      writer,
      'const serverDev = yield* Command.Dev("server-dev", {',
      () => {
        writer.writeLine(`command: "${plan.config.packageManager} run dev:bare",`);
        writer.writeLine('cwd: "../../apps/server",');
        writer.writeLine("env: observabilityResources.runtimeEnv,");
      },
      "});",
    );
  }
  if (plan.needsStandaloneWebDev) {
    writeObject(
      writer,
      'const webDev = yield* Command.Dev("web-dev", {',
      () => {
        writer.writeLine(`command: "${plan.config.packageManager} run dev:bare",`);
        writer.writeLine('cwd: "../../apps/web",');
        writer.writeLine("env: observabilityResources.runtimeEnv,");
      },
      "});",
    );
  }
}

function writeVercelEnvSync(writer: AlchemyWriter, plan: AlchemyDeploymentPlan): void {
  if (!plan.hasAxiomVercelRuntime) return;

  writer.writeLine("const isDev = yield* Alchemy.ALCHEMY_DEV;");
  writer.writeLine("const { stage } = yield* Alchemy.Stack;");
  writer.writeLine('if (!isDev && (stage === "preview" || stage === "production")) {');
  writer.indent(() => {
    writeObject(
      writer,
      'yield* Command.Exec("axiom-vercel-env", {',
      () => {
        writer.writeLine(`command: \`${plan.config.packageManager} run env:\${stage}\`,`);
        writer.writeLine('cwd: "../..",');
        writer.writeLine("env: observabilityResources.runtimeEnv,");
        writer.writeLine('memo: { include: ["scripts/sync-vercel-env.ts", "vercel.json"] },');
      },
      "});",
    );
  });
  writer.writeLine("}");
}

function writeStack(writer: AlchemyWriter, plan: AlchemyDeploymentPlan): void {
  writer.writeLine("export default Alchemy.Stack(");
  writer.indent(() => {
    writer.writeLine(`${JSON.stringify(plan.config.projectName)},`);
    writeStackOptions(writer, plan);
    writer.writeLine("Effect.gen(function* () {");
    writer.indent(() => {
      if (plan.hasAxiom) {
        writer.writeLine("const observabilityResources = yield* observability;");
      }
      if (plan.hasTurnstile) {
        writer.writeLine("const turnstileResources = yield* turnstileWidget;");
      }
      if (plan.emailSes) {
        writer.writeLine("yield* emailResources;");
      }
      if (plan.server.target !== "none") {
        writer.writeLine("const serverWorker = yield* server;");
      }
      writeStackWebResource(writer, plan);
      if (writeAddonStackResources(writer, plan)) writer.blankLine();
      writeStandaloneDevResources(writer, plan);
      writeVercelEnvSync(writer, plan);
      writer.blankLine();
      writeObject(
        writer,
        "return {",
        () => {
          if (plan.web.target !== "none") writer.writeLine("web: webWorker.url,");
          else if (plan.needsStandaloneWebDev) writer.writeLine("web: webDev.url,");
          if (plan.server.target !== "none") {
            writer.writeLine(
              plan.server.target === "aws" && plan.server.compute === "lambda"
                ? "server: serverWorker.functionUrl,"
                : "server: serverWorker.url,",
            );
          } else if (plan.needsStandaloneServerDev) writer.writeLine("server: serverDev.url,");
          if (plan.hasAxiom) writer.writeLine("axiomDataset: observabilityResources.dataset.name,");
          if (plan.hasTurnstile) writer.writeLine("turnstileWidget: turnstileResources.sitekey,");
        },
        "};",
      );
    });
    writer.writeLine("}),");
  });
  writer.writeLine(");");
}

export function generateAlchemyRun(config: ProjectConfig): string {
  const plan = createAlchemyDeploymentPlan(config);
  const writer = createAlchemyWriter();

  writeImports(writer, plan);
  writer.blankLine();
  writer.blankLine();
  writeAwsNetworkResources(writer, plan);
  if (plan.hasAwsNetwork) writer.blankLine();
  writeDatabaseResources(writer, plan);
  if (
    plan.hasAlchemyManagedDatabase ||
    plan.hasPrismaDeploy ||
    plan.hasD1Resource ||
    plan.hasNeonServer
  ) {
    writer.blankLine();
  }
  writeObservabilityResources(writer, plan);
  if (plan.hasAxiom) writer.blankLine();
  writeAddonResources(writer, plan);
  if (hasAddonRenderers(plan)) writer.blankLine();
  writeTurnstileResources(writer, plan);
  if (plan.hasTurnstile) writer.blankLine();
  writeEmailResources(writer, plan);
  if (plan.hasEmail) writer.blankLine();
  writeServerResource(writer, plan);
  if (plan.server.target !== "none") writer.blankLine();
  writeExportedWebResource(writer, plan);
  if (plan.web.target !== "none") writer.blankLine();
  writeStack(writer, plan);

  const source = writer.toString();
  return source.includes("Config.")
    ? source
    : source.replace('import * as Config from "effect/Config";\n', "");
}

export function processAlchemyRun(vfs: VirtualFileSystem, config: ProjectConfig): void {
  vfs.writeFile("packages/infra/alchemy.run.ts", generateAlchemyRun(config));
}
