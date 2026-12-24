import { isAlchemyDeployTarget, type ProjectConfig } from "@better-t-stack/types";

/** Whether the project gets `packages/infra`: something in the stack is provisioned by Alchemy. */
export function usesInfraPackage(
  config: Pick<ProjectConfig, "webDeploy" | "serverDeploy" | "addons" | "emailDeploy">,
): boolean {
  return (
    ["cloudflare", "prisma"].includes(config.webDeploy) ||
    ["cloudflare", "prisma"].includes(config.serverDeploy) ||
    isAlchemyDeployTarget(config.webDeploy) ||
    isAlchemyDeployTarget(config.serverDeploy) ||
    config.addons.includes("axiom") ||
    config.addons.includes("turnstile") ||
    config.emailDeploy === "ses"
  );
}
