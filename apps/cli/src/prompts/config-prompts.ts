import { DEFAULT_CONFIG } from "../constants";
import { withDbSetupMode } from "../helpers/core/db-setup-options";
import type {
  Addons,
  API,
  Auth,
  Backend,
  Database,
  DatabaseSetup,
  DbSetupOptions,
  EmailDeploy,
  EmailRenderer,
  Frontend,
  I18n,
  I18nOptions,
  ORM,
  PackageManager,
  Payments,
  ProjectConfig,
  Runtime,
  ServerDeploy,
  ShadcnConfig,
  WebDeploy,
} from "../types";
import { isSilent } from "../utils/context";
import { UserCancelledError } from "../utils/errors";
import { getAddonsChoice } from "./addons";
import { getApiChoice } from "./api";
import { getAuthChoice } from "./auth";
import { getBackendFrameworkChoice } from "./backend";
import { getDatabaseChoice } from "./database";
import { getDBSetupChoice, getDbProvisioningChoice } from "./database-setup";
import { getEmailDeployChoice } from "./email-deploy";
import { getEmailsChoice } from "./emails";
import { getFrontendChoice } from "./frontend";
import { getGitChoice } from "./git";
import { getI18nLibraryChoice, getI18nOptionsChoice } from "./i18n";
import { buildI18nPromptContext } from "./i18n-options";
import { getinstallChoice } from "./install";
import { CREATE_STEP_FLAGS, setMissingChoiceFlag } from "./missing-choices";
import { navigableGroup } from "./navigable-group";
import { getORMChoice } from "./orm";
import { getPackageManagerChoice } from "./package-manager";
import { getPaymentsChoice } from "./payments";
import { getPortlessChoice } from "./portless";
import { getRuntimeChoice } from "./runtime";
import { getServerDeploymentChoice } from "./server-deploy";
import { getShadcnChoice } from "./shadcn";
import { getDeploymentChoice } from "./web-deploy";

type PromptGroupResults = {
  frontend: Frontend[];
  backend: Backend;
  runtime: Runtime;
  database: Database;
  orm: ORM;
  api: API;
  auth: Auth;
  payments: Payments;
  emails: EmailRenderer;
  addons: Addons[];
  i18n: I18n;
  i18nOptions: I18nOptions | undefined;
  dbSetup: DatabaseSetup;
  git: boolean;
  packageManager: PackageManager;
  install: boolean;
  portless: boolean;
  webDeploy: WebDeploy;
  serverDeploy: ServerDeploy;
  shadcn: ShadcnConfig | undefined;
  emailDeploy: EmailDeploy;
  dbSetupMode: DbSetupOptions["mode"];
};

/** The default stack (`--yes` alone) as answers to the create prompts. */
function defaultStackAnswers(): Partial<PromptGroupResults> {
  return {
    frontend: [...DEFAULT_CONFIG.frontend],
    backend: DEFAULT_CONFIG.backend,
    runtime: DEFAULT_CONFIG.runtime,
    api: DEFAULT_CONFIG.api,
    database: DEFAULT_CONFIG.database,
    orm: DEFAULT_CONFIG.orm,
    dbSetup: DEFAULT_CONFIG.dbSetup,
    auth: DEFAULT_CONFIG.auth,
    payments: DEFAULT_CONFIG.payments,
    emails: DEFAULT_CONFIG.emailRenderer,
    addons: [...DEFAULT_CONFIG.addons],
    i18n: DEFAULT_CONFIG.i18n,
    webDeploy: DEFAULT_CONFIG.webDeploy,
    serverDeploy: DEFAULT_CONFIG.serverDeploy,
    emailDeploy: DEFAULT_CONFIG.emailDeploy,
    git: DEFAULT_CONFIG.git,
    packageManager: DEFAULT_CONFIG.packageManager,
    install: DEFAULT_CONFIG.install,
    portless: DEFAULT_CONFIG.portless,
  };
}

/**
 * Asks for every choice the flags leave open. With `preferDefaultStack` each prompt starts
 * from the default stack's answer where it fits the flags and the answers before it; run
 * under `withPromptDefaults` (`--yes` with stack flags), those are the answers taken.
 */
export async function gatherConfig(
  flags: Partial<ProjectConfig>,
  projectName: string,
  projectDir: string,
  relativePath: string,
  options: {
    skipCompatibilityChecks?: boolean;
    manualDb?: boolean;
    preferDefaultStack?: boolean;
  } = {},
) {
  if (isSilent()) {
    return {
      projectName,
      projectDir,
      relativePath,
      addonOptions: flags.addonOptions,
      dbSetupOptions: flags.dbSetupOptions,
      frontend: flags.frontend ?? [...DEFAULT_CONFIG.frontend],
      backend: flags.backend ?? DEFAULT_CONFIG.backend,
      runtime: flags.runtime ?? DEFAULT_CONFIG.runtime,
      database: flags.database ?? DEFAULT_CONFIG.database,
      orm: flags.orm ?? DEFAULT_CONFIG.orm,
      auth: flags.auth ?? DEFAULT_CONFIG.auth,
      payments: flags.payments ?? DEFAULT_CONFIG.payments,
      emailRenderer: flags.emailRenderer ?? DEFAULT_CONFIG.emailRenderer,
      emailDeploy: flags.emailDeploy ?? DEFAULT_CONFIG.emailDeploy,
      i18n: flags.i18n ?? DEFAULT_CONFIG.i18n,
      i18nOptions: flags.i18nOptions,
      addons: flags.addons ?? [...DEFAULT_CONFIG.addons],
      git: flags.git ?? DEFAULT_CONFIG.git,
      packageManager: flags.packageManager ?? DEFAULT_CONFIG.packageManager,
      install: flags.install ?? DEFAULT_CONFIG.install,
      portless: flags.portless ?? DEFAULT_CONFIG.portless,
      dbSetup: flags.dbSetup ?? DEFAULT_CONFIG.dbSetup,
      api: flags.api ?? DEFAULT_CONFIG.api,
      webDeploy: flags.webDeploy ?? DEFAULT_CONFIG.webDeploy,
      serverDeploy: flags.serverDeploy ?? DEFAULT_CONFIG.serverDeploy,
      shadcn: flags.shadcn,
      userRoles: flags.userRoles,
      rls: flags.rls,
      separateSessions: flags.separateSessions,
    };
  }

  const result = await navigableGroup<PromptGroupResults>(
    {
      frontend: ({ previousAnswer }) =>
        getFrontendChoice(flags.frontend, flags.backend, flags.auth, previousAnswer),
      backend: ({ results, previousAnswer }) =>
        getBackendFrameworkChoice(flags.backend, results.frontend, previousAnswer),
      runtime: ({ results, previousAnswer }) =>
        getRuntimeChoice(flags.runtime, results.backend, previousAnswer),
      api: ({ results, previousAnswer }) =>
        getApiChoice(flags.api, results.frontend, results.backend, previousAnswer) as Promise<API>,
      database: ({ results, previousAnswer }) =>
        getDatabaseChoice(flags.database, results.backend, results.runtime, previousAnswer),
      orm: ({ results, previousAnswer }) =>
        getORMChoice(
          flags.orm,
          results.database !== "none",
          results.database,
          results.backend,
          results.runtime,
          previousAnswer,
        ),
      dbSetup: ({ results, previousAnswer }) =>
        getDBSetupChoice(
          results.database ?? "none",
          flags.dbSetup,
          results.orm,
          results.backend,
          results.runtime,
          previousAnswer,
        ),
      auth: ({ results, previousAnswer }) =>
        getAuthChoice(flags.auth, results.backend, results.frontend, previousAnswer),
      payments: ({ results, previousAnswer }) =>
        getPaymentsChoice(
          flags.payments,
          results.auth,
          results.backend,
          results.frontend,
          previousAnswer,
        ),
      emails: ({ previousAnswer }) => getEmailsChoice(flags.emailRenderer, previousAnswer),
      addons: ({ results, previousAnswer }) =>
        getAddonsChoice(
          flags.addons,
          results.frontend,
          results.auth,
          results.backend,
          results.runtime,
          previousAnswer,
          results.api,
          results.orm,
          results.database,
          results.dbSetup,
        ),
      i18n: ({ results, previousAnswer }) =>
        getI18nLibraryChoice(flags.i18n, buildI18nPromptContext(flags, results), previousAnswer),
      i18nOptions: ({ results, previousAnswer }) =>
        getI18nOptionsChoice(
          results.i18n ?? flags.i18n ?? "none",
          flags.i18nOptions,
          buildI18nPromptContext(flags, results),
          previousAnswer,
        ),
      webDeploy: ({ results, previousAnswer }) =>
        getDeploymentChoice(
          flags.webDeploy,
          results.runtime,
          results.backend,
          results.frontend,
          results.dbSetup,
          results.database,
          results.orm,
          results.addons,
          previousAnswer,
        ),
      serverDeploy: ({ results, previousAnswer }) =>
        getServerDeploymentChoice(
          flags.serverDeploy,
          results.runtime,
          results.backend,
          results.webDeploy,
          previousAnswer,
        ),
      shadcn: async ({ results, previousAnswer }) =>
        // The default stack configures no shadcn theme.
        options.preferDefaultStack && flags.shadcn === undefined
          ? undefined
          : getShadcnChoice(flags.shadcn, results.frontend ?? [], previousAnswer),
      emailDeploy: ({ results, previousAnswer }) =>
        getEmailDeployChoice(
          flags.emailDeploy,
          results.backend,
          results.webDeploy,
          results.serverDeploy,
          previousAnswer,
        ),
      dbSetupMode: ({ results, previousAnswer }) =>
        getDbProvisioningChoice(
          flags.dbSetupOptions?.mode ?? (options.manualDb === true ? "manual" : undefined),
          results.dbSetup,
          results.backend,
          results.webDeploy,
          results.serverDeploy,
          previousAnswer,
        ),
      git: ({ previousAnswer }) => getGitChoice(flags.git, previousAnswer),
      packageManager: ({ previousAnswer }) =>
        getPackageManagerChoice(flags.packageManager, previousAnswer),
      install: ({ previousAnswer }) => getinstallChoice(flags.install, previousAnswer),
      portless: ({ previousAnswer }) => getPortlessChoice(flags.portless, previousAnswer),
    },
    {
      preselected: options.skipCompatibilityChecks
        ? { ...flags, i18n: flags.i18n ?? "none" }
        : undefined,
      sections: [
        { label: "App", prompts: ["frontend", "backend", "runtime", "api"] },
        { label: "Data", prompts: ["database", "orm", "dbSetup"] },
        {
          label: "Product",
          prompts: ["auth", "payments", "emails", "addons", "i18n", "i18nOptions", "shadcn"],
        },
        {
          label: "Ship",
          prompts: [
            "webDeploy",
            "serverDeploy",
            "emailDeploy",
            "dbSetupMode",
            "git",
            "packageManager",
            "install",
            "portless",
          ],
        },
      ],
      onCancel: () => {
        throw new UserCancelledError({ message: "Operation cancelled" });
      },
      onStep: (name) => setMissingChoiceFlag(CREATE_STEP_FLAGS[name]),
      initialAnswers: options.preferDefaultStack ? defaultStackAnswers() : undefined,
    },
  );
  setMissingChoiceFlag(undefined);

  return {
    projectName: projectName,
    projectDir: projectDir,
    relativePath: relativePath,
    addonOptions: flags.addonOptions,
    dbSetupOptions: withDbSetupMode(flags.dbSetupOptions, result.dbSetupMode),
    frontend: result.frontend,
    backend: result.backend,
    runtime: result.runtime,
    database: result.database,
    orm: result.orm,
    auth: result.auth,
    payments: result.payments,
    emailRenderer: result.emails,
    emailDeploy: result.emailDeploy,
    i18n: result.i18n,
    i18nOptions: result.i18nOptions,
    addons: result.addons,
    git: result.git,
    packageManager: result.packageManager,
    install: result.install,
    portless: result.portless,
    dbSetup: result.dbSetup,
    api: result.api,
    webDeploy: result.webDeploy,
    serverDeploy: result.serverDeploy,
    shadcn: result.shadcn,
    userRoles: flags.userRoles,
    rls: flags.rls,
    separateSessions: flags.separateSessions,
  };
}
