import type { z } from "zod";

import type { AppSpecSchema, BackendSchema, FrontendSchema, RuntimeSchema } from "./schemas";

export type AppSpec = z.infer<typeof AppSpecSchema>;
type Frontend = z.infer<typeof FrontendSchema>;
type Backend = z.infer<typeof BackendSchema>;
type Runtime = z.infer<typeof RuntimeSchema>;

/** An app after the first of its kind, generated into `apps/<name>`. */
export type ExtraApp =
  | { kind: "frontend"; name: string; frontend: Frontend }
  | { kind: "backend"; name: string; backend: Backend; runtime?: Runtime }
  | { kind: "mobile"; name: string; frontend: Frontend };

/**
 * `apps` split into the single-app fields the generator already understands
 * (the first app of each kind, in its canonical folder) and the extra apps
 * added after it.
 */
export interface NormalizedApps {
  frontend: Frontend[];
  backend: Backend;
  /** Undefined when the first backend leaves the runtime to the defaults. */
  runtime?: Runtime;
  extraApps: ExtraApp[];
}

export type NormalizeAppsResult =
  | { ok: true; value: NormalizedApps }
  | { ok: false; errors: string[] };

const NATIVE_FRONTENDS: ReadonlySet<Frontend> = new Set([
  "native-bare",
  "native-uniwind",
  "native-unistyles",
]);
/** Backends that live inside another app or service and so only work as the first backend. */
const PRIMARY_ONLY_BACKENDS: ReadonlySet<Backend> = new Set(["self", "convex"]);

const CANONICAL_FOLDERS = new Map<AppSpec["kind"], string>([
  ["frontend", "web"],
  ["backend", "server"],
  ["mobile", "native"],
]);

export function normalizeApps(apps: readonly AppSpec[]): NormalizeAppsResult {
  const errors: string[] = [];
  const seenKinds = new Set<AppSpec["kind"]>();
  const usedFolders = new Set<string>();
  const label = (app: AppSpec, index: number) => `apps[${index}] (${app.kind})`;

  let web: Frontend | undefined;
  let native: Frontend | undefined;
  let backend: Backend | undefined;
  let runtime: Runtime | undefined;
  const extraApps: ExtraApp[] = [];

  apps.forEach((app, index) => {
    const where = label(app, index);
    const first = !seenKinds.has(app.kind);
    seenKinds.add(app.kind);
    const canonical = CANONICAL_FOLDERS.get(app.kind) ?? app.kind;

    if (
      app.kind === "frontend" &&
      (app.frontend === "none" || NATIVE_FRONTENDS.has(app.frontend))
    ) {
      errors.push(`${where}: "${app.frontend}" is not a web frontend`);
    }
    if (app.kind === "mobile" && !NATIVE_FRONTENDS.has(app.frontend)) {
      errors.push(`${where}: "${app.frontend}" is not a native frontend`);
    }
    if (app.kind === "backend") {
      if (app.backend === "none") errors.push(`${where}: leave the backend out instead of "none"`);
      if (!first && PRIMARY_ONLY_BACKENDS.has(app.backend)) {
        errors.push(`${where}: "${app.backend}" can only be the first backend`);
      }
      if (PRIMARY_ONLY_BACKENDS.has(app.backend) && app.runtime !== undefined) {
        errors.push(`${where}: "${app.backend}" has no runtime of its own`);
      }
    }

    if (first) {
      if (app.name !== undefined && app.name !== canonical) {
        errors.push(`${where}: the first ${app.kind} app is always apps/${canonical}`);
      }
      usedFolders.add(canonical);
      if (app.kind === "frontend") web = app.frontend;
      else if (app.kind === "mobile") native = app.frontend;
      else {
        backend = app.backend;
        runtime = PRIMARY_ONLY_BACKENDS.has(app.backend) ? "none" : app.runtime;
      }
      return;
    }

    if (app.name === undefined) {
      errors.push(`${where}: name it; only the first ${app.kind} app gets a default folder`);
      return;
    }
    if (usedFolders.has(app.name) || [...CANONICAL_FOLDERS.values()].includes(app.name)) {
      errors.push(`${where}: apps/${app.name} is already taken`);
      return;
    }
    usedFolders.add(app.name);
    if (app.kind === "backend") {
      const inherited = runtime !== undefined && runtime !== "none" ? runtime : undefined;
      const extra: ExtraApp = { kind: "backend", name: app.name, backend: app.backend };
      const own = app.runtime ?? inherited;
      if (own !== undefined) extra.runtime = own;
      extraApps.push(extra);
    } else {
      extraApps.push({ kind: app.kind, name: app.name, frontend: app.frontend });
    }
  });

  if (errors.length > 0) return { ok: false, errors };
  const frontend = [web, native].filter((value): value is Frontend => value !== undefined);
  const value: NormalizedApps = {
    frontend: frontend.length > 0 ? frontend : ["none"],
    backend: backend ?? "none",
    extraApps,
  };
  if (backend === undefined) value.runtime = "none";
  else if (runtime !== undefined) value.runtime = runtime;
  return { ok: true, value };
}
