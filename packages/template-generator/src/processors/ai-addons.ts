import { getAiAgentHost, type ProjectConfig } from "@better-t-stack/types";

import type { VirtualFileSystem } from "../core/virtual-fs";
import { addPackageDependency, type AvailableDependencies } from "../utils/add-deps";

type PackageJson = { scripts?: Record<string, string> };

/**
 * Adds the Mastra, assistant-ui and CopilotKit packages. Server packages go to the app
 * that hosts the agent (`apps/server`, or `apps/web` with backend `self`); the chat UI
 * packages go to the web app.
 */
export function processAiAddonDeps(vfs: VirtualFileSystem, config: ProjectConfig): void {
  const host = getAiAgentHost(config);
  if (host === "none") return;

  const hasMastra = config.addons.includes("mastra");
  const hasAssistantUi = config.addons.includes("assistant-ui");
  const hasCopilotKit = config.addons.includes("copilotkit");

  const hostPkgPath = host === "server" ? "apps/server/package.json" : "apps/web/package.json";
  const webPkgPath = "apps/web/package.json";

  if (vfs.exists(hostPkgPath)) {
    const dependencies: AvailableDependencies[] = [];
    const devDependencies: AvailableDependencies[] = [];

    if (hasMastra) {
      dependencies.push("@mastra/core", "@mastra/ai-sdk", "@mastra/libsql", "ai", "zod");
      // Per-user conversation memory needs a signed-in user to own each thread.
      if (config.auth === "better-auth") dependencies.push("@mastra/memory");
      devDependencies.push("mastra");
    } else if (hasAssistantUi) {
      dependencies.push("ai", "@ai-sdk/google");
    }
    if (hasCopilotKit) {
      dependencies.push("@copilotkit/runtime");
      // @ag-ui/mastra imports these peers at runtime.
      if (hasMastra) {
        dependencies.push("@ag-ui/mastra", "@ag-ui/client", "@ag-ui/core", "@mastra/client-js");
      }
    }

    addPackageDependency({ vfs, packagePath: hostPkgPath, dependencies, devDependencies });

    if (hasMastra) {
      const pkg = vfs.readJson<PackageJson>(hostPkgPath);
      if (pkg) {
        // Mastra Studio: a local playground for the agents in src/mastra.
        pkg.scripts = { ...pkg.scripts, "mastra:dev": "mastra dev" };
        vfs.writeJson(hostPkgPath, pkg);
      }
    }
  }

  if (vfs.exists(webPkgPath)) {
    const dependencies: AvailableDependencies[] = [];
    if (hasAssistantUi) {
      dependencies.push(
        "@assistant-ui/react",
        "@assistant-ui/ai-sdk",
        "@assistant-ui/react-markdown",
        "ai",
      );
    }
    if (hasCopilotKit) dependencies.push("@copilotkit/react-core");
    if (dependencies.length > 0) {
      addPackageDependency({ vfs, packagePath: webPkgPath, dependencies });
    }
  }
}
