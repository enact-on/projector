# Gaps and bugs found while moving the factory scaffold onto Projector

Source: the factory plugin (`enact-on/factory`) now generates every new code repo with Projector and then applies its
own "standard layer" of quality gates on top (factory decision D-095, 2026-12-16). Two projects were generated from
this repository at commit 9767226 (3.49.6) and checked:

- **Sample A**: Projector's own quality addons: `--apps` next + admin next + hono, oRPC, Drizzle, Postgres, Better Auth with organization, admin, two-factor and auth emails, `--rls`, `--user-roles`, `--i18n i18next`, addons `turborepo eslint husky commitlint dependency-cruiser knip boundaries vitest playwright stryker env-check varlock`.
- **Sample B**: the stack factory uses (the same apps, `--i18n none`, addons `turborepo boundaries auth-organization auth-admin`), with factory's standard layer applied on top.

Each task stands alone; take them in any order. Status: `[ ]` open, `[x]` done. Bugs come first: each one stops a fresh
project from passing its own checks. The feature tasks are gates factory adds today; once Projector generates one,
factory can stop adding it (the factory side is in `plugins/factory/skills/scaffold/references/standard-layer.md`).

---

## Bugs (a fresh project fails its own checks)

### B1 [ ] `--i18n i18next`: `packages/i18n` fails `check-types`

Sample A, `pnpm check-types` (TypeScript 6):

- `scripts/apply.ts(26,64)`: TS2339 `items` does not exist on `readonly ApplyItem[] | ApplyPayload`.
- `scripts/apply.ts(29,4)`: TS7006 `item` implicitly has an `any` type.
- `scripts/lib/catalogs.ts(100,30)`: TS2542 the index signature of `Catalog` only permits reading.

Factory keeps `--i18n none` and its own i18n package until this passes. Add the i18next stack to the build matrix that runs `check-types`.

### B2 [ ] `eslint` addon: `prefer-const` error in `packages/auth/src/index.ts`

Sample A, `eslint .`: `64:7 'authAdapter' is never reassigned. Use 'const' instead` (with organization, admin, auth emails and `--rls`). It is an error, so the first `pnpm run check` fails. The same run reports an unused `eslint-disable` directive in `packages/db/src/env.ts:4`.

### B3 [ ] `knip` addon: the generated `knip.json` does not cover every app

Sample A, `pnpm lint:unused` exits 1:

- Only `apps/web` has its `entry` and `ignoreDependencies: ["@swc/helpers"]`. The second Next.js app (`apps/admin`) gets neither, so `@swc/helpers` is reported unused there.
- `apps/server/src/i18n.ts`, `apps/server/src/i18n-demo.ts` and `packages/i18n/i18next.config.ts` are reported as unused files.
- Unused dependencies: `@orpc/server` in both Next.js apps, `better-auth` and `i18next` in `apps/server`, root `zod`.
- Duplicate export `o|publicProcedure` in `packages/api/src/index.ts`; unused exported type `Context` in `apps/server/src/context.ts`; hint `./src/hooks/**/*.ts` (entry not found in `packages/ui/package.json`).

Generate the knip config per app from the `--apps` list, and add a test that runs knip on a multi-app sample.

### B4 [ ] Upstream names in output that should name Projector

- `bts.jsonc` `reproducibleCommand` is `pnpm create better-t-stack@latest …`. Rerunning it installs upstream, which silently drops every Projector feature. Print the Projector form, for example `node <projector>/apps/cli/dist/cli.mjs create …`, or a `projector` bin once one exists.
- The `bts.jsonc` header comment says `Add addons: pnpm dlx create-better-t-stack@latest add`.
- The end-of-run messages say `pnpm dlx create-better-t-stack@latest history`, "Like Better T Stack? Star the project on GitHub", and list the upstream sponsors.

### B5 [ ] Non-interactive runs hang instead of failing

- A choice left out (`--email-renderer`, `--email-deploy`, `--i18n`, `--shadcn-preset`) opens a prompt even when stdin is not a terminal. An agent or CI run then waits forever. When stdin is not a TTY, exit with code 2 and list the missing flags.
- `--yes` cannot be combined with any stack flag, so there is no way to say "these flags, defaults for the rest".
- `generate app` and `generate package` refuse `--no-install`; only `--install false` works. `create` accepts `--no-install`. Accept both everywhere.

### B6 [ ] Without `varlock`, `apps/<app>/src/env.ts` is an unchecked cast that nothing imports

Sample B: `export const ENV = { NEXT_PUBLIC_SERVER_URL: process.env.NEXT_PUBLIC_SERVER_URL as string }`. Nothing validates it, and knip reports the file as unused. `apps/server/src/env.runtime.ts` reads `process.env` directly. Generate a validated module (for example zod or `@t3-oss/env-core`) and route every `process.env` read through it.

---

## Feature tasks: gates factory adds that Projector could generate

### G1 [ ] Strictest TypeScript base, and every app extends it

Factory replaces `packages/config/tsconfig.base.json` with these flags added to Projector's: `exactOptionalPropertyTypes`, `noImplicitOverride`, `noImplicitReturns`, `noPropertyAccessFromIndexSignature`, `allowUnreachableCode: false`, `allowUnusedLabels: false`, `useUnknownInCatchVariables`, target `ES2023`. Today the Next.js apps write a standalone `tsconfig.json` that does not extend the base, so they miss even `noUncheckedIndexedAccess`.

Offer this as an option (`--strict-ts`) or make it the default. Sample B under these flags had a single error in generated code: `packages/ui/src/components/sonner.tsx` passes `theme` as possibly `undefined` (TS2375).

### G2 [ ] A strict ESLint preset

Projector's `eslint` addon uses `tseslint.configs.recommended` and turns `no-unused-vars` down to a warning. Factory's config (`skills/scaffold/templates/eslint.config.mjs` in the factory repo) adds:

- `strictTypeChecked` with `projectService`.
- `consistent-type-assertions: never`, so values are narrowed with a guard or a zod parse instead of `as X`.
- `ban-ts-comment`, and `eslint-comments/require-description` plus `no-unlimited-disable`. `reportUnusedDisableDirectives: error`.
- Size limits: `complexity` 10, `max-depth` 3, `max-params` 4, `max-lines-per-function` 60, `max-lines` 300.
- `no-console` (a logger instead), and `process.env` only in env modules.
- No `.only` or `.skip` in tests, and no coverage-ignore comments.
- The ORM and driver imported only in `packages/db`.
- `jsx-a11y` recommended, and `i18next/no-literal-string` on JSX text and user-facing attributes.

Sample B reported 385 errors in 47 generated files under this config. Most need fixing in the templates anyway: 38 `no-misused-promises`, 24 `no-floating-promises`, 19 `no-console`, 13 `process.env` reads outside an env module, and 12 type assertions. The other 234 were untranslated strings (G3). One preset (`--addons eslint-strict`, or an option on `eslint`) would bring most of this into Projector.

### G3 [ ] Generated screens use translation keys

With `--i18n i18next` the auth screens still contain English literals (`sign-in-form.tsx`: "Sign in successful", "Email", ...); Sample B counted 234 such strings across the two Next.js apps. When an i18n library is chosen, generate the auth flows, settings, organization and admin screens with keys in the source catalog. Toast texts count too.

### G4 [ ] Database access only in `packages/db`

`packages/api/src/access.ts` runs the membership query (`findMembership`, drizzle `and`/`eq` on `member`) inside the API package. Factory forbids ORM imports outside `packages/db` with both depcruise and ESLint, so it moves the query to `packages/db/src/repositories/membership.ts` on every project. Generate it there and keep `hasRole` and the role lists in `access.ts`. A `--rls` project's `withTenant` import from `@<scope>/db/tenant` already follows this layout.

### G5 [ ] Row-level security that fails closed

Factory's schema skill writes its own tenancy layer instead of `--rls`, because it needs:

- A named bypass, `withSystem(db, reason, fn)`, under an `app_system` role (`NOLOGIN NOSUPERUSER BYPASSRLS`). It is the only way across tenants: jobs and schedules use it to list work, then `withTenant` for each tenant.
- `FORCE ROW LEVEL SECURITY` on every policy table, so the table owner is bound too.
- A production login role that is not the owner (`NOSUPERUSER NOBYPASSRLS`, granted `app_tenant` and `app_system`), so a query outside both helpers sees no rows.
- A branded `TenantId` type, and shared filters (`scopedToTenant`, `notDeleted`) for tables that use query scoping without RLS.
- An isolation test template (tenant A reads none of B's rows and cannot write one) that runs as `app_tenant`. A superuser or PGlite ignores RLS, so a test that runs as either proves nothing.

With these in `--rls`, factory could pass `--rls` and drop its templates.

### G6 [ ] A CI workflow with the checks

Projector generates only `.github/workflows/mutation-testing.yml`. Factory adds `ci.yml`:

- `permissions: contents: read`, `concurrency`, a timeout, and third-party actions pinned by commit SHA.
- `pnpm install --frozen-lockfile`, then typecheck, lint, format check, dependency rules, knip, i18n check, tests with coverage thresholds, build (env keys from `vars` and `secrets`), and `pnpm audit --audit-level high`.

Generate it from the chosen addons: a step for each check the project has. A secret scan (gitleaks, as this repository's own CI does) would also fit.

### G7 [ ] Git hooks that run the full checks

`husky` writes only `lint-staged` in pre-commit, and lint-staged runs `eslint --fix` and `prettier --write`, which quietly rewrite staged files. Factory's hooks:

- **pre-commit**: lint-staged with `eslint --max-warnings=0` and `prettier --check`, then `typecheck`.
- **commit-msg**: commitlint.
- **pre-push**: lint, test, dependency rules, i18n check, env check.

Offer a `strict` hook profile with these.

### G8 [ ] Coverage thresholds and machine-readable results

The per-app `vitest.config.ts` files report coverage without thresholds. Factory runs one root vitest run with JSON and JUnit reporters (results in a known folder), 100% thresholds on the shared helpers package, and thresholds per finished module. A root config that aggregates the workspaces through `test.projects` and has a threshold option would cover the generic part.

### G9 [ ] A shared helpers package

Factory adds `packages/shared` with tests at 100% coverage:

- money in minor units;
- number, date and money formatting through `Intl` only (lint forbids `toLocaleString` and `new Intl` elsewhere);
- dates in UTC;
- `AppError` with codes;
- a `logger` (the only place `console` is allowed);
- branded IDs (`Brand`, `TenantId`, `UserId`, `toId`, `Actor`);
- `notImplemented()` for stubs.

Projector's i18n package has a `format.ts`. A small `--addons shared` would put these in one place.

### G10 [ ] Security headers from the first commit

Factory adds to each Next.js `next.config.ts` a `headers()` with `Content-Security-Policy: frame-ancestors 'none'; base-uri 'self'; object-src 'none'`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin`. The Hono server gets `app.use(secureHeaders())`.

### G11 [ ] Ports and URLs from the environment

- The server listens on a typed `PORT` env key (default 3000) instead of the literal in `serve()`, so a second copy of the stack (staging) can run beside the dev stack.
- e2e helpers read the URLs from one `e2e/env.ts` (`E2E_BASE_URL`, `SERVER_URL`).
- One root Playwright config gives each app its own `webServer` (each reused when it answers) and a project for each extra app.

Today `playwright.config.ts` is per app, and only `apps/web` has `test:e2e` at the root.

### G12 [ ] Next.js `check-types` regenerates route types first

`check-types` is `tsc -b ../../packages/api && tsc --noEmit`, which checks whatever the git-ignored `.next/types` holds. After a switch from a branch with more routes, it fails on `.next/types/validator.ts`. Factory prefixes `next typegen && ` for every Next.js app. The admin task T2 in `template-followups.md` mentions this for the admin app only.

### G13 [ ] Option: no self sign-up

For staff-only apps: `emailAndPassword.disableSignUp: true`, no sign-up form and no toggle on `/login`, and a seed that inserts users directly. Factory does this by hand when the answer is "a team adds every login". A `--no-sign-up` flag (or a per-app option in `--apps`) would cover it.

### G14 [ ] Starter pages are marked or left out

`/` and `/dashboard` are placeholders that no requirement asks for. Factory marks them `// factory:starter-page`, and its QA lists the ones still live before a milestone. Generate them with a marker comment, or offer `--no-starter-pages`.

---

## Kept in factory (not for Projector)

These depend on factory's project files and stay in factory:

- AC traceability (`ac-index`) and test-first commit checks.
- Task IDs in commits, and the CRM.
- Module-aware dependency rules generated from `.project/modules.json`, and per-module coverage.
- Locked configs and the edit guard, and vendored `tools/factory`.
