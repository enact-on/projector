import type { ProjectConfig } from "@better-t-stack/types";

/** What sending through Amazon SES needs. */
export const SES_ENV_KEYS = [
  "EMAIL_FROM",
  "AWS_REGION",
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
];

/**
 * Variables only a deployment needs. A fresh project has no value for them and still works:
 * development prints emails to the server console and answers agent requests with a setup
 * message. The server throws when one is missing in production.
 */
export function getProductionOnlyEnvKeys(
  config: Pick<ProjectConfig, "emailDeploy">,
): ReadonlySet<string> {
  const keys = new Set(["GOOGLE_GENERATIVE_AI_API_KEY"]);
  if (config.emailDeploy !== "none") keys.add("EMAIL_FROM");
  if (config.emailDeploy === "ses") for (const key of SES_ENV_KEYS) keys.add(key);
  return keys;
}
