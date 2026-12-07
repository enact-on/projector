import { writeObject } from "../../writer";
import type { AddonRenderer } from "../types";

export const neonAiGatewayRenderer: AddonRenderer = {
  resources(writer) {
    writer.writeLine("export const neonAiGateway = Effect.flatMap(neonBranch, (neonBranch) =>");
    writer.indent(() => {
      writeObject(
        writer,
        'Neon.AIGateway("ai-gateway", {',
        () => {
          writer.writeLine("branch: neonBranch,");
        },
        "}),",
      );
    });
    writer.writeLine(");");
  },
  serverPrelude(writer) {
    writer.writeLine("yield* neonAiGateway;");
  },
  appDeps() {
    return ["ai", "@neon/ai-sdk-provider"];
  },
  exampleTemplatePrefix: "addons/neon-ai-gateway",
};
