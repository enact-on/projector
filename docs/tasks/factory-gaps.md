# Gaps and bugs found while moving the factory scaffold onto Projector

Source: the factory plugin (`enact-on/factory`) now generates every new code repo with Projector and then applies its
own "standard layer" of quality gates on top (factory decision D-095, 2026-12-16). Two projects were generated from
this repository at commit 9767226 (3.49.6) and checked:

- **Sample A**: Projector's own quality addons: `--apps` next + admin next + hono, oRPC, Drizzle, Postgres, Better Auth with organization, admin, two-factor and auth emails, `--rls`, `--user-roles`, `--i18n i18next`, addons `turborepo eslint husky commitlint dependency-cruiser knip boundaries vitest playwright stryker env-check varlock`.
- **Sample B**: the stack factory uses (the same apps, `--i18n none`, addons `turborepo boundaries auth-organization auth-admin`), with factory's standard layer applied on top.

Each task stands alone; take them in any order. Status: `[ ]` open, `[x]` done. Bugs come first: each one stops a fresh
project from passing its own checks. The feature tasks are gates factory adds today; once Projector generates one,
factory can stop adding it (the factory side is in `plugins/factory/skills/scaffold/references/standard-layer.md`).

The bugs were rechecked on 2026-12-17 against main at 4f368f4f: Sample A was generated again with pnpm (Sample B's stack
for B6, without factory's layer) and the failing command was run; each status line says how.

---

## Bugs (a fresh project fails its own checks)

### B1 [x] `--i18n i18next`: `packages/i18n` fails `check-types`

Status: fixed on main in 4f368f4f. Checked: `pnpm check-types` in a regenerated Sample A passes in `packages/i18n`, and the `next-apps-i18next-knip` build sample (added for B3, i18next, `BTS_BUILD_SAMPLES=1`) passes its workspace type checks. The i18next stacks were already in the build matrix (`gen-tooling-nx-i18next`, `gen-aws-i18next`, `gen-prisma-i18next`).

Sample A, `pnpm check-types` (TypeScript 6):

- `scripts/apply.ts(26,64)`: TS2339 `items` does not exist on `readonly ApplyItem[] | ApplyPayload`.
- `scripts/apply.ts(29,4)`: TS7006 `item` implicitly has an `any` type.
- `scripts/lib/catalogs.ts(100,30)`: TS2542 the index signature of `Catalog` only permits reading.

Factory keeps `--i18n none` and its own i18n package until this passes. Add the i18next stack to the build matrix that runs `check-types`.

### B2 [x] `eslint` addon: `prefer-const` error in `packages/auth/src/index.ts`

Status: fixed in 9bc1b60f (test b4fb4d25). Checked: still failed at 4f368f4f (`eslint .` on Sample A, `70:7 'authAdapter' is never reassigned`); after the fix `eslint .` reports 0 errors. The unused `eslint-disable` in `packages/db/src/env.ts` (varlock codegen output) was no longer reported.

Sample A, `eslint .`: `64:7 'authAdapter' is never reassigned. Use 'const' instead` (with organization, admin, auth emails and `--rls`). It is an error, so the first `pnpm run check` fails. The same run reports an unused `eslint-disable` directive in `packages/db/src/env.ts:4`.

### B3 [x] `knip` addon: the generated `knip.json` does not cover every app

Status: fixed in ea9b55d8 (tests 7ffd5fc6). Checked: still failed at 4f368f4f (`pnpm lint:unused` exit 1: 3 unused files, 5 unused exports); after the fix it exits 0 on Sample A, and the new `next-apps-i18next-knip` build sample runs `lint:unused` after install. Warning-level findings (unused dependencies, the `Context` type, the `o|publicProcedure` duplicate, the `packages/ui` hint) are left as they are.

Sample A, `pnpm lint:unused` exits 1:

- Only `apps/web` has its `entry` and `ignoreDependencies: ["@swc/helpers"]`. The second Next.js app (`apps/admin`) gets neither, so `@swc/helpers` is reported unused there.
- `apps/server/src/i18n.ts`, `apps/server/src/i18n-demo.ts` and `packages/i18n/i18next.config.ts` are reported as unused files.
- Unused dependencies: `@orpc/server` in both Next.js apps, `better-auth` and `i18next` in `apps/server`, root `zod`.
- Duplicate export `o|publicProcedure` in `packages/api/src/index.ts`; unused exported type `Context` in `apps/server/src/context.ts`; hint `./src/hooks/**/*.ts` (entry not found in `packages/ui/package.json`).

Generate the knip config per app from the `--apps` list, and add a test that runs knip on a multi-app sample.

### B4 [x] Upstream names in output that should name Projector

Status: fixed in 3da3e11b (tests f751cae3). Checked: still present at 4f368f4f (Sample A's `bts.jsonc` and end-of-run output); now `bts.jsonc`, the history hint and the "requires a task runner" error use the README's `node /path/to/projector/apps/cli/dist/cli.mjs`, and the star request and sponsor list are gone. Left alone: the `$schema` URL, the `sponsors` command, and the MCP addon's `create-better-t-stack@latest mcp` server entry, which needs a published package.

- `bts.jsonc` `reproducibleCommand` is `pnpm create better-t-stack@latest …`. Rerunning it installs upstream, which silently drops every Projector feature. Print the Projector form, for example `node <projector>/apps/cli/dist/cli.mjs create …`, or a `projector` bin once one exists.
- The `bts.jsonc` header comment says `Add addons: pnpm dlx create-better-t-stack@latest add`.
- The end-of-run messages say `pnpm dlx create-better-t-stack@latest history`, "Like Better T Stack? Star the project on GitHub", and list the upstream sponsors.

### B5 [x] Non-interactive runs hang instead of failing

Status: the first and third points are fixed in 0e55ed40 (tests 9987095c); the `--yes` point is still open and moved to B8. Checked: at 4f368f4f `create` without `--email-renderer` waited at the prompt on an open pipe, and without `--i18n-locales` it crashed on a closed stdin ("unsettled top-level await"); now both exit 2 and list the missing flags. `generate package` and `generate app` accept `--no-install`.

- A choice left out (`--email-renderer`, `--email-deploy`, `--i18n`, `--shadcn-preset`) opens a prompt even when stdin is not a terminal. An agent or CI run then waits forever. When stdin is not a TTY, exit with code 2 and list the missing flags.
- `--yes` cannot be combined with any stack flag, so there is no way to say "these flags, defaults for the rest".
- `generate app` and `generate package` refuse `--no-install`; only `--install false` works. `create` accepts `--no-install`. Accept both everywhere.

### B6 [x] Without `varlock`, `apps/<app>/src/env.ts` is an unchecked cast that nothing imports

Status: fixed in 9600ac30 (tests adf776a4). Each web and native app's env module (`src/env.ts`; `env.public.ts` on Cloudflare, `env.generated.ts` in SvelteKit) now validates its public variables with Zod, using env-check's types, and throws with the variable's name; Next.js lists each `NEXT_PUBLIC_*` key and `NODE_ENV` literally. The templates that read public variables directly (Next.js auth, oRPC and tRPC clients and route error page, captcha keys, Commet, Sentry, PostHog, telemetry and OneSignal for Next.js, Vite, Solid, Astro and Expo) read them through `ENV`. Varlock output is unchanged (byte-identical across 14 varlock stacks). Checked: Sample B's stack regenerated with pnpm runs `install`, `check-types` (7 tasks) and `build` (both Next.js apps); `NEXT_PUBLIC_SERVER_URL=not a url next build` stops with "Invalid environment variables … → at NEXT_PUBLIC_SERVER_URL"; with the `knip` addon `lint:unused` exits 0 and lists no unused files; `check-types` passes for TanStack Router (sentry, posthog, onesignal, recaptcha, auth emails; also `build`), Next.js with the same addons, TanStack Start, React Router, Solid, Astro, SvelteKit, Nuxt and Expo. Left as they are: server-side reads (`env.runtime.ts` checks presence, and types only with env-check; AWS, Neon and AI addon files and fullstack Next.js server code still read `process.env`), Nuxt app code that reads `useRuntimeConfig()` and SvelteKit code that imports `$app/env/public` (framework config, not `process.env`), the Nuxt Sentry server config, and `process.env.NEXT_RUNTIME` in `instrumentation.ts`.

Sample B: `export const ENV = { NEXT_PUBLIC_SERVER_URL: process.env.NEXT_PUBLIC_SERVER_URL as string }`. Nothing validates it, and knip reports the file as unused. `apps/server/src/env.runtime.ts` reads `process.env` directly. Generate a validated module (for example zod or `@t3-oss/env-core`) and route every `process.env` read through it.

### B7 [x] `check-types` fails in `packages/api` with auth emails and React Email

Found while checking B1. Sample A, `pnpm check-types`: `packages/api`'s `tsc -p tsconfig.test.json` fails with TS6142 (`--jsx` is not set) on `packages/email`'s `.tsx` templates, because `extends` does not carry `references` and tsc reads `packages/auth` from source.

Status: fixed in d07861e2 (test e04e10a8). Checked: `turbo run check-types --force` passes in all nine workspaces of Sample A.

### B8 [x] Non-interactive gaps left after B5

Status: fixed in 332fbc63 (tests 1be136b1). Checked against the built CLI with stdin an open pipe: at db41a013 `--yes --frontend next` exited 1 ("Cannot combine --yes with core stack configuration flags"), a full set of flags with `--db-setup neon` wrote the project and then waited at "Neon setup: choose mode", and `generate package` / `generate app` without a name waited at their prompts. Now `--yes --frontend next --database mongodb` creates the project with Prisma and the default stack for the rest (`--yes --frontend tanstack-router` plans the same config as `--yes`), the Neon run exits 2 naming `--manual-db` before writing anything, `--yes` with Neon takes manual setup, `--yes --addons turborepo ultracite` runs Ultracite with its defaults, and both `generate` commands exit 2 listing the missing flags. A terminal run still opens the Neon prompts and the `generate` prompt. Addon setup prompts (Ultracite, MCP, Skills, Fumadocs, OpenTUI, WXT) take their `create-json` defaults without a terminal instead of exiting 2, because `create` has no flag for addon options and the files are already written at that point.

- `--yes` cannot be combined with any stack flag, so there is no way to say "these flags, defaults for the rest" (moved from B5).
- Without a terminal, prompts that run while the project is written (database provider setup, ultracite, mcp, skills and the other addon setups) and `generate` prompts for a missing name or kind still wait for input.

---

## Feature tasks: gates factory adds that Projector could generate

None of G1–G14 was found on main at 4f368f4f. Checked in the regenerated Sample A: the base tsconfig flags (G1), the ESLint preset (G2), English literals in `sign-in-form.tsx` (G3), the membership query in `packages/api/src/access.ts` (G4), no `withSystem` or `FORCE ROW LEVEL SECURITY` (G5), only `mutation-testing.yml` (G6), Husky hooks (G7), no coverage thresholds (G8), no `packages/shared` (G9), no security headers (G10), the literal server port (G11), `check-types` without `next typegen` (G12), no `disableSignUp` (G13), no starter-page marker (G14).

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

Status: started. The example feature and generated resources are translated with i18next, through the `msg` and `msgText` template helpers (`src/core/message-helpers.ts`). The auth, settings, organization and admin screens still have English literals; moving them to the same helpers is the next step.

### G4 [ ] Database access only in `packages/db`

`packages/api/src/access.ts` runs the membership query (`findMembership`, drizzle `and`/`eq` on `member`) inside the API package. Factory forbids ORM imports outside `packages/db` with both depcruise and ESLint, so it moves the query to `packages/db/src/repositories/membership.ts` on every project. Generate it there and keep `hasRole` and the role lists in `access.ts`. A `--rls` project's `withTenant` import from `@<scope>/db/tenant` already follows this layout.

### G5 [ ] Row-level security that fails closed

Factory's schema skill writes its own tenancy layer instead of `--rls`, because it needs:

- A named bypass, `withSystem(db, reason, fn)`, under an `app_system` role (`NOLOGIN NOSUPERUSER BYPASSRLS`). It is the only way across tenants: jobs and schedules use it to list work, then `withTenant` for each tenant.
- `FORCE ROW LEVEL SECURITY` on every policy table, so the table owner is bound too.
- A production login role that is not the owner (`NOSUPERUSER NOBYPASSRLS`, granted `app_tenant` and `app_system`), so a query outside both helpers sees no rows.
- A branded `TenantId` type, and shared filters (`scopedToTenant`, `notDeleted`) for tables that use query scoping without RLS.
- An isolation test template (tenant A reads none of B's rows and cannot write one) that runs as `app_tenant`. A superuser or PGlite ignores RLS, so a test that runs as either proves nothing.
  Status: done with `example-feature` and `generate resource`: their tests switch to `app_tenant` through `withTenant` on PGlite, and fail when that switch is removed.

With these in `--rls`, factory could pass `--rls` and drop its templates.

Status: partly done (item 9 in `real-build-improvements.md`). `--rls` now has `withSystem` under `app_system` (a
policy per tenant table rather than `BYPASSRLS`, so the owner needs no `BYPASSRLS` to create it), `FORCE ROW LEVEL
SECURITY`, and a server login that is not the owner and holds no rights on tenant tables. Still open: the branded
`TenantId` and the shared filters.

### G6 [x] A CI workflow with the checks

Status: done with `--addons github-actions`, which runs `verify:fresh` (or the checks that need no environment). Lint and formatting are part of it through the new `check:ci` script. Still open: pinning actions by commit SHA, coverage thresholds (G8), an audit step and a secret scan.

Projector generates only `.github/workflows/mutation-testing.yml`. Factory adds `ci.yml`:

- `permissions: contents: read`, `concurrency`, a timeout, and third-party actions pinned by commit SHA.
- `pnpm install --frozen-lockfile`, then typecheck, lint, format check, dependency rules, knip, i18n check, tests with coverage thresholds, build (env keys from `vars` and `secrets`), and `pnpm audit --audit-level high`.

Generate it from the chosen addons: a step for each check the project has. A secret scan (gitleaks, as this repository's own CI does) would also fit.

### G7 [x] Git hooks that run the full checks

**Done, changed:** built as the `strict-hooks` addon, not as written here. Every check on each push became the longest wait of a grown project; the profile is described in [faster-checks.md](./faster-checks.md).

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

### G12 [x] Next.js `check-types` regenerates route types first

Status: done. Every Next.js app's `check-types` runs `next typegen` first, except with Varlock on Prisma Compute: there, reading `next.config.ts` needs the deployment's encryption key.

`check-types` is `tsc -b ../../packages/api && tsc --noEmit`, which checks whatever the git-ignored `.next/types` holds. After a switch from a branch with more routes, it fails on `.next/types/validator.ts`. Factory prefixes `next typegen && ` for every Next.js app. The admin task T2 in `template-followups.md` mentions this for the admin app only.

### G13 [ ] Option: no self sign-up

For staff-only apps: `emailAndPassword.disableSignUp: true`, no sign-up form and no toggle on `/login`, and a seed that inserts users directly. Factory does this by hand when the answer is "a team adds every login". A `--no-sign-up` flag (or a per-app option in `--apps`) would cover it.

### G14 [ ] Starter pages are marked or left out

`/` and `/dashboard` are placeholders that no requirement asks for. Factory marks them `// factory:starter-page`, and its QA lists the ones still live before a milestone. Generate them with a marker comment, or offer `--no-starter-pages`.

Status: partly answered. With `example-feature`, `/dashboard` shows real data. `/` is still a placeholder, and there is no marker or option.

### G15 [x] anti-slop addon

Status: done in 4be56214 (tests de729055), template fixes in 9d2816a0 (tests 4b8f84e1, 56cc1b92). Factory passes `--addons anti-slop` instead of adding the rules itself.

`--addons anti-slop` copies the ten anti-slop Oxlint rules Projector vendors (dmmulroy/anti-slop, MIT) into `tools/oxlint/anti-slop/` with their licence, and writes `.oxlintrc.anti-slop.json`: nine rules as errors, `no-object-parameters` off (it conflicts with ESLint's `max-params`), Oxlint's default rules off. The root gets `lint:slop` (`oxlint -c .oxlintrc.anti-slop.json`), root `lint` runs it, and `oxlint` and `@oxlint/plugins` are devDependencies. With knip, `knip.json` ignores unused exports in the vendored helpers. The config is a file of its own, so it works with or without the `eslint` and `oxlint` addons.

Checked: `anti-slop-scaffold.test.ts` runs the rules on 95 generated stacks: the factory stack, the factory stack with Projector's quality addons, RLS and user roles, the common frontends, APIs, payments and native apps, and 21 i18n stacks. The i18n stacks are each library on TanStack Router and Next.js, the factory stack with i18next, and stacks for Solid, Nuxt, Svelte, React Router, TanStack Start with a native app, Clerk, prefix and domain routing, auth emails with shadcn/ui, and WXT. The other 59 add the Sentry, PostHog, Turnstile and OneSignal addons. The `factory-next-apps-anti-slop` build sample installs the factory stack, runs `lint`, type-checks and builds. The `ultracite-lint-clean` build sample (Lingui, Ultracite and anti-slop) runs `lint` too.

i18n: fixed in 705794bd (tests e63ab2a0). The i18n package, its app wiring and the Better Auth i18n code now pass the rules with every `--i18n` library. With Ultracite, `ultracite init` removed `oxlint`, so `lint:slop` could not run; fixed in 1a20b5ae (test 76547d38), which puts Oxlint back after init. Addons: fixed in c1f68d9d (tests 6fc9341f). The `sentry`, `posthog`, `turnstile` and `onesignal` outputs now pass the rules: 59 more stacks cover Sentry, PostHog and OneSignal on every web frontend that takes them, the factory stack with Sentry and PostHog, Sentry's server SDK and Cloudflare entry points, OneSignal in a native app, and each Turnstile widget (React, Solid, Svelte, Nuxt, Astro) with a Hono Worker or a fullstack backend and with each i18n library. Stacks and addons that no test uses can still have findings: a fullstack SvelteKit app (`--backend self`) fails on the `typeof window` checks in `src/lib/orpc.ts` and `src/lib/orpc.server.ts`; that is the oRPC template, not an addon, and is left for its own task.

---

## Kept in factory (not for Projector)

These depend on factory's project files and stay in factory:

- AC traceability (`ac-index`) and test-first commit checks.
- Task IDs in commits, and the CRM.
- Module-aware dependency rules generated from `.project/modules.json`, and per-module coverage.
- Locked configs and the edit guard, and vendored `tools/factory`.
