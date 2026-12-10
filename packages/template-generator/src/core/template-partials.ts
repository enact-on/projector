// Web apps deployed next to their server import getServerUrl from one module per app
// (src/lib/server-url.ts, app/lib/server-url.ts in Nuxt); processServerUrlModules writes it.
const getServerUrlImport = `{{#if (and (eq webDeploy serverDeploy) (or (eq webDeploy "vercel") (eq webDeploy "docker")))}}
import { getServerUrl } from "{{from}}";
{{/if}}`;

// Loads the server's .env files for scripts and configs under packages/db. The import and
// the call are separate partials so a script can keep every import above the call.
const databaseEnvImport = `{{#if (includes addons "varlock")}}
import "varlock/auto-load";
{{else}}
import { config } from "dotenv";
{{/if}}`;

const databaseEnvConfig = `{{#unless (includes addons "varlock")}}
config({
  path: [
    "../../apps/{{#if (eq backend "self")}}web{{else}}server{{/if}}/.env.local",
    "../../apps/{{#if (eq backend "self")}}web{{else}}server{{/if}}/.env",
  ],
  quiet: true,
});
{{/unless}}`;

const databaseEnvLoader = `${databaseEnvImport}

${databaseEnvConfig}`;

export const templatePartials = {
  databaseEnvConfig,
  databaseEnvImport,
  databaseEnvLoader,
  getServerUrlImport,
};
