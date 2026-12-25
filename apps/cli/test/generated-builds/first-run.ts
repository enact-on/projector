import { BROWSER_PROBE_END, BROWSER_PROBE_START, probeInBrowser } from "./browser";
import { runCommand } from "./harness";
import type { SelectedBuildSample } from "./samples";

/**
 * Signs up in the generated web app the way a developer does on the first run: no email
 * provider, so the verification link comes from the server's console.
 */
const SIGN_UP_PROBE = `${BROWSER_PROBE_START}
  const page = await openPage();
  await page.goto(\`\${WEB_ORIGIN}/login\`, { waitUntil: "networkidle" });
  await page.locator("input[name=name]").fill("First Run");
  await page.locator("input[name=email]").fill("first-run@example.com");
  await page.locator("input[name=password]").fill("First-run-password-1");
  await page.locator("form button[type=submit]").click();
  await page.waitForURL("**/verify-email**");

  let link;
  for (let attempt = 0; attempt < 100 && !link; attempt++) {
    link = /https?:\\/\\/\\S+\\/verify-email\\?\\S+/u.exec(readFileSync(SERVER_LOG, "utf8"))?.[0];
    if (!link) await page.waitForTimeout(100);
  }
  if (!link) throw new Error("The server console has no verification link.");
  await page.goto(link);

  await page.goto(\`\${WEB_ORIGIN}/dashboard\`);
  await page.getByText("Welcome First Run").waitFor();
${BROWSER_PROBE_END}`;

/**
 * What a developer sees first: the project passes its own formatter, and signing up in a real
 * browser works against the separate API server without any account or key.
 * Run after `verify-fresh`, which leaves each `.env` and the local database in place.
 */
export async function validateFirstRun(sample: SelectedBuildSample, projectDir: string) {
  if (!sample.checks.includes("first-run")) return;
  await runCommand(sample.name, projectDir, "pnpm", ["exec", "prettier", "--check", "."]);
  await probeInBrowser(sample, projectDir, SIGN_UP_PROBE);
}
