import { AUTH_EMAIL_ADDONS, type ProjectConfig } from "@better-t-stack/types";

import type { VirtualFileSystem } from "../core/virtual-fs";
import { addPackageDependency, type AvailableDependencies } from "../utils/add-deps";

const AUTH_PACKAGE = "packages/auth/package.json";
const EMAIL_PACKAGE = "packages/email/package.json";
const WEB_PACKAGE = "apps/web/package.json";

/** Adds the packages the Better Auth plugin addons import on the server and in the web app. */
export function processAuthAddonDeps(vfs: VirtualFileSystem, config: ProjectConfig): void {
  if (config.auth !== "better-auth" || config.backend === "convex") return;
  const { addons } = config;

  if (vfs.exists(AUTH_PACKAGE)) {
    const dependencies: AvailableDependencies[] = [];
    if (addons.includes("auth-passkey")) {
      // createAuth's inferred type names @simplewebauthn/server types. Declaring it lets
      // `tsc -b` emit declarations under isolated installs, where it is otherwise unreachable.
      dependencies.push("@better-auth/passkey", "@simplewebauthn/server");
    }
    const usesEmailPackage =
      addons.some((addon) => AUTH_EMAIL_ADDONS.includes(addon)) &&
      vfs.exists(EMAIL_PACKAGE) &&
      (config.emailDeploy === "ses" || config.emailRenderer === "react-email");
    addPackageDependency({
      vfs,
      packagePath: AUTH_PACKAGE,
      dependencies,
      customDependencies: usesEmailPackage
        ? {
            [`@${config.projectName}/email`]: config.packageManager === "npm" ? "*" : "workspace:*",
          }
        : undefined,
    });
  }

  if (vfs.exists(WEB_PACKAGE)) {
    const dependencies: AvailableDependencies[] = [];
    if (addons.includes("auth-passkey")) dependencies.push("@better-auth/passkey");
    if (addons.includes("auth-two-factor")) dependencies.push("react-qr-code");
    if (dependencies.length > 0) {
      addPackageDependency({ vfs, packagePath: WEB_PACKAGE, dependencies });
    }
  }
}
