# Follow-up tasks from a reference app build

Source: building a private reference app (a multi-tenant SaaS) with this CLI (December 2026; last updated 2026-12-25). Each task stands alone; take them in any order. Status: `[ ]` open, `[x]` done.
Evidence for each gap is in the reference app's history and in private build notes kept outside this repo (numbers in brackets).

---

## Feature tasks

### T1 [ ] Mark one app as the admin app

Requested by the user. Next.js only for now. After the apps are chosen, if at least one Next.js app is in the setup, ask:

1. "Is one of these apps an admin app?" (yes / no; default no).
2. If yes: "Which one?", listing only the Next.js apps picked in this run. Design the check so TanStack Start can be added to the allowed list later.

Wire it through every entry point:

- **Schema**: an `admin: true` flag on one app in `--apps` (`ExtraAppSchema` in `packages/types/src/schemas.ts` covers apps after the first).
- **Prompts**: `promptExtraApps` and `promptAccess` run after the main questions, once the list of apps is final. The question belongs next to separate sign-in in `apps/cli/src/prompts/access.ts`.
- **Validation**: at most one admin app, and it must be Next.js. Say why the option is unavailable without Better Auth and `auth-organization`. `validateAccessConfig` in `packages/types/src/access.ts` is the place.
- **`bts.jsonc`** and the reproducible command. `update` generates from `bts.jsonc`, so a flag it does not store would turn the admin app back into a customer app.
- **`generate app`**: decide whether an admin app can be added later.

Tests: prompt flow, JSON validation errors, and that only the chosen app's output differs.

### T2 [ ] Generate the admin app as a staff console, not a copy of the customer app

Depends on T1. The list below is what the reference app's admin app has (its staff console) [29].

#### What exists to build on

Paths under `packages/{auth,db,api}` are in a generated project; their templates are in `packages/template-generator/templates`.

- `--separate-sessions` (item 1 in `real-build-improvements.md`) gives an extra app its own Better Auth instance at `/api/<name>-auth`, with its own cookie names and a derived secret. It runs on the API server, for Hono on Bun or Node only. Users and accounts are shared with the customer app.
- `auth-admin` generates an `/admin` page with user roles, bans and impersonation in the web app, for customer accounts with the admin role.
- `packages/auth/src/permissions.ts` declares permissions per role; `src/template-handlers/access-control.ts` writes it.
- `withSystem` in `packages/db/src/tenant.ts` is the way across tenants in `--rls` projects. It takes a reason.
- `packages/api/test/database.ts`, from the example feature, runs tests on an in-memory Postgres (PGlite) with the project's schema and its row-level security roles. The operations tests can use it, so they need no database server.
- The example feature is the pattern for screens: `app-shell.tsx` (sidebar), list with search and paging in the URL, forms that share the API's schema, and an in-place delete confirmation.
- `packages/db/scripts/seed.ts` shows how to create an account with a password from a script (`better-auth/crypto`), which `admin:create` needs.
- `APP_SCOPED_ADDONS` in `src/generators/workspace-app-wiring.ts` keeps addons out of extra apps.

#### Settle first, with the user

1. **Separate staff accounts or shared ones?** The reference app has its own `admin_*` tables and `ADMIN_AUTH_SECRET`, so a leaked customer secret or account never reaches the console. Building on `--separate-sessions` is much less work, but staff would be customer accounts with a role.
2. **Where does staff sign-in run?** The reference app mounts it in the admin app (`/api/admin-auth`), which works with every API server. `--separate-sessions` mounts instances on the Hono server.
3. **What does the first version include?** Credits and credit adjustments come from the reference product and have no counterpart in Projector (A3 below). Suggested first version: staff sign-in with 2FA, users, organizations, staff and the audit log, with impersonation as a second step.
4. **Which stacks?** Suggested: the example feature's stack (Next.js, oRPC, Drizzle, Postgres, organizations). `getOrganizationFeatureIssue` in `packages/types/src/compatibility.ts` already checks it.
5. **Fixed or editable staff roles?** Suggested: editable, stored in tables from the start (T4).

#### What the staff console has

- A separate Better Auth instance for staff: `admin_*` tables, its own secret (`ADMIN_AUTH_SECRET`) and cookie prefix, no sign-up, mounted at `/api/admin-auth` in the admin app; a browser-safe constants module.
- Admin roles and permissions (`super_admin`, `admin`, `support`; as starting rows if roles are editable, see T4) with an access-control statement for users, workspaces, credits, billing, staff and audit.
- Login, TOTP or backup-code challenge, mandatory 2FA enrolment, password reset.
- `requireStaff(permissions)` guard used by every page and server action.
- Operations module: each operation re-checks permission and writes the audit log in the same transaction. Users (search, suspend/lift, impersonate), workspaces (members, credit history, adjustments), staff (create, role change, disable; protect the last super admin), audit log.
- Impersonation: single-use one-minute grant, exchange endpoint on the customer auth, banner and stop on the web app, endpoints blocked while impersonating, `pathMethods` for stop [27], read-only subscription list allowed [31].
- `admin:create` bootstrap script (the admin package is `"type": "module"` so tsx allows top-level await) [32].
- Forms post with `method="post"` and stay disabled until hydrated (F28); field ids from `useId` (F33).
- Staff role changes lock the super-admin rows (`FOR UPDATE`) so two concurrent demotions cannot remove the last super admin.
- Playwright E2E against `next build && next start` (dev compiles time out), with a global setup that creates a staff account and enrols TOTP through the API.
- English-only by default (no i18n library in the admin app); no oRPC client or customer billing UI.
- Tests: operations and server actions against a test database, guard with mocks, nav by role; coverage scope `src/server`, `src/lib`.

#### Suggested order

1. T1: the flag, prompts, validation, `bts.jsonc` and `update`. The output stays the same.
2. Staff sign-in: tables, auth instance, login with 2FA, `requireStaff`, `admin:create`, and its keys in `.env.example`, `bootstrap` and env-check.
3. The shell and read-only screens: users, organizations, audit log.
4. Operations with their audit entries and tests: suspend and lift, staff management, the last super admin.
5. Impersonation.
6. A build sample that signs in to the console in a browser, docs, and a line in the generated `AGENTS.md`.

Each step can be merged on its own. Done means: a new project passes `verify:fresh` with the console, a customer account cannot reach any admin page or operation, and the customer app's output is unchanged apart from impersonation.

### T4 [ ] Roles and permissions managed in the app

Requested by the user: roles stored in the database and edited on a screen. Studied on 2026-12-25 against Better Auth 1.7.30, by reading its source and running a script against it. No code yet.

#### Three kinds of people

| Who                                                      | Works for                         | Role is stored in                          | Can do today                                                                      |
| -------------------------------------------------------- | --------------------------------- | ------------------------------------------ | --------------------------------------------------------------------------------- |
| Organization roles: `owner`, `admin`, `member`           | The customer                      | `member.role`, per organization            | Manage their own organization: members, billing, projects                         |
| Platform `admin` (`auth-admin` addon)                    | The company that runs the product | `user.role`                                | List, ban, delete and impersonate any user, set roles, on `/admin` in the web app |
| Staff: `super_admin`, `admin`, `support` (T2, not built) | The company that runs the product | `admin_*` tables, if accounts are separate | The admin app: users, organizations, staff and the audit log, each by permission  |

An organization `admin` and a platform `admin` are unrelated. Staff would replace the platform `admin` in projects with an admin app.

#### What can be dynamic

Roles, the permissions each one grants, and who holds them can live in the database. The list of possible permissions stays in code: `invoice: ["delete"]` means something only because a procedure checks it. The screen shows that list as checkboxes. A resource from `generate resource` declares its permissions in `packages/auth/src/permissions.ts`, so it would appear there by itself.

#### Organization roles: Better Auth has most of it

`organization({ ac, dynamicAccessControl: { enabled: true } })` adds an `organizationRole` table (organization, role name, permissions as JSON) and endpoints to create, list, update and delete roles. Confirmed by running it:

- A role cannot get a resource that is not declared, or a permission its creator lacks.
- A role that members hold cannot be deleted.
- A permission removed from a role stops working on the next check.

Problems the generated code has to solve:

1. **Assigning a role does not check its permissions.** A member whose custom role grants only `member: ["update"]` made themselves `admin`. One with `invitation: ["create"]` invited someone as `admin`. Only `owner` is protected. Check that the person assigning holds every permission of the new role, for both paths. `beforeUpdateMemberRole` is not told who is making the change, so this needs a request-level `hooks.before` on the endpoints, or our own procedure with the endpoints closed.
2. **Renaming a role takes it away from its members.** Only the role's row changes; `member.role` keeps the old name, which then grants nothing. From the source, invitations keep it too. Keep the name fixed and put an editable label in an additional field.
3. **Roles passed in `roles` cannot be edited or replaced.** With only `owner` passed, `admin` and `member` can be rows that customers edit (confirmed). Until those rows exist, a `member` can do nothing, so create them with the organization, and in a migration for existing ones.
4. **Nothing in the table stops duplicate names.** The library checks first and inserts afterwards. Add a unique index on organization and role.
5. **No limit on roles** unless `maximumRolesPerOrganization` is set.

Our own code assumes fixed roles in these places:

- `hasOrganizationPermission` in the generated `permissions.ts` looks only at roles in code and ignores any other name. It feeds `orgPermissionProcedure` and the `canCreate`, `canUpdate` and `canDelete` flags in the example feature and `generate resource`.
- `findMembership` in `packages/api/src/access.ts` reads the role name on each request. It can load the role's permissions in the same query, so changes apply at once without a cache.
- `ORGANIZATION_MANAGER_ROLES` checks names. Replace it with a permission.
- The role picker and invitation form in `organization-settings.tsx`, and the native organization screen.
- The auth schema, per ORM and database.

#### Platform and staff roles: we would build it

The admin plugin takes its roles as an option and rejects any other name, so it has no version of this. For the staff console, own tables fit better: `admin_role` and `admin_role_permission`, with staff linked to a role by id. Epic Stack uses this shape (`Role` and `Permission` tables, permissions as action, entity and `own` or `any`). `requireStaff(permissions)` reads them, so T2's operations do not depend on where roles come from.

#### Rules for both

- One role is fixed in code and always has every permission: `owner` for organizations, `super_admin` for staff. Otherwise a wrong click locks everyone out. The last holder cannot be removed.
- Nobody can grant, assign, edit or remove a role that has permissions they lack.
- Every change to a role or an assignment goes in the audit log, in the same transaction.
- The server decides. The screen hides buttons from the flags the API returns, never from role names.
- A new permission reaches the fixed role by itself. Other roles get it when someone ticks it; the screen marks it as new.

#### Suggested order

1. Staff roles in tables from the start, as part of T2 steps 2 and 4. Moving them later would mean a migration.
2. Organization roles as an option on `auth-organization`, off by default: most products do well with three fixed roles, and this adds a table, a screen and a query. Start with Drizzle and Next.js.
3. Have `generate resource` cover projects with the option on.

Tests: each problem above as a failing case first (self-promotion, inviting above oneself, renaming, duplicate names), removing a permission during a session, two organizations with a role of the same name, and that a project without the option is unchanged.

#### To decide with the user

- Do customers edit roles in their own organization, staff in the console, or both? The two are separate pieces of work.
- One role per person, or several? Better Auth allows several, comma-separated. One is easier to explain and to show.
- Are limits to a person's own records needed ("edit own projects")? Better Auth's permissions have no such notion; Epic Stack's do. Suggested: leave it out of the first version.

### T3 [ ] Port the remaining reference-app learnings into the central templates

Everything below that is a plain fix. Each is its own task so it can land in a small PR with a test.

---

## Fix tasks (one per gap)

- [x] F1 [1] i18n integration inserts a second `user:` key into `betterAuth({...})`. Fix is uncommitted in `processors/i18n/integrations.ts` on branch `fix/template-gaps`; add a test and commit.
- [x] F2 [2] Put React and react-dom in the pnpm catalog so every app resolves one version.
- [x] F3 [3] i18n package scripts call `bun`/`bunx` on pnpm and npm stacks.
- [x] F4 [4] `rls-setup.ts` imports dotenv from `src`; move it to `scripts/`.
- [x] F5 [5] Pin lefthook instead of `latest`.
- [x] F6 [6] Generate `.gitattributes` (LF) so Windows checkouts pass Biome.
- [x] F7 [7] Add Ultracite presets for the selected stack (next, vitest, playwright, drizzle).
- [x] F8 [8] OneSignal native reject handler loses `return undefined` under `ultracite fix`.
- [x] F9 [9] Clear the ~105 Biome findings in generated code; add a test that a fresh project lints clean.
  - Status: Fixed. The `ultracite-lint-clean` build sample (pnpm, TanStack Router, Hono, Drizzle, oRPC, Better Auth with organization, social, email and two-factor, Stripe, Lingui en/fr, Vitest, Playwright, knip, env-check, boundaries) runs `ultracite init` as `create` does, installs, runs `ultracite fix`, and requires `ultracite check`, `check-types`, `lint:architecture`, `lint:unused` and `build` to pass. Fixing it also fixed two template bugs: Lingui demos dropped `count` from plural messages (now `<Plural>`), and the Lingui Vite plugin's `configPath` was relative to the cwd, so knip failed to load `apps/web/vite.config.ts` from the root (now resolved from the config file).
- [x] F10 [10] Server `compile` script uses `bun build --compile` on Node stacks.
- [x] F11 [11] `auth:generate` uses unpinned `pnpm dlx auth@latest`.
- [x] F12 [12] [24] Tests and scripts are never typechecked; add `tsconfig.test.json` and include `scripts/`.
  - Status: Packages built with `tsc -b` get a `tsconfig.test.json` (tests, scripts, root configs) that `check-types` runs; workspaces that do not emit (i18n, SvelteKit) have their own include widened. Lingui's `bun-preload.ts` is only generated with a Bun host, since its imports are only installed then.
- [x] F13 [13] Conditional spread of the captcha plugin erases inferred Session fields.
  - Status: Not applicable to projector: the captcha plugin is always listed (no conditional spread) and dev uses Cloudflare test keys.
- [x] F14 [14] Non-source locale catalogs are generated nearly empty.
  - Status: Decided to keep them empty and let the translate skill fill them, the same for every library: the source catalog holds the messages, every other locale starts empty, and the runtimes fall back to the source locale. Paraglide no longer ships the es/fr demo text for non-source locales (the templates stay for es/fr source locales), and i18next writes `{}` instead of English copies. Lingui and Wuchale already started empty. `i18n:check` reports the empty catalogs as missing until they are translated; the README's Quality Gates says so.
- [x] F15 [15] Email `expiresIn` defaults to the English "10 minutes"; pass localized link lifetimes.
- [x] F16 [16] `getServerUrl` duplicated with dead code in web auth client and oRPC util.
- [x] F17 [17] `packages/auth/src/email.tsx` generated but unreachable.
- [x] F18 [18] Native `package.json` has no `"type"`, so env-check warns.
- [x] F19 [19] Hono `serve` has no graceful shutdown; unknown errors can leak messages.
  - Status: Hono, Express, Fastify and Elysia all close gracefully and hide 5xx messages.
- [x] F20 [20] lefthook never installed: add a root `prepare: lefthook install`.
- [ ] F21 [21] Turbo strict env hides `TEST_DATABASE_URL`, so DB tests silently skip; give each package its own test database.
  - Status: Not applicable yet: generated projects shipped no database tests, so nothing reads `TEST_DATABASE_URL`. The example feature and `generate resource` since brought database tests that run on PGlite in memory, so they need no URL. Only tests on a real server would need this.
- [x] F22 [22] `ultracite fix` leaves empty `if (error) {}` blocks in web `payments.ts`.
- [x] F23 [23] Server `jsxImportSource: hono/jsx` breaks React Email under tsx; add pragmas to email templates.
  - Status: Also fixed packages/auth tsconfig (jsx + .tsx include) for auth-emails + react-email; a full sample now typechecks.
- [x] F24 [25] Web pages query org data before the session resolves; add a workspace gate.
  - Status: The organization page (web `OrganizationSettings`, native `OrganizationScreen`) now resolves the session first and only then renders an `OrganizationWorkspace`, keyed by user, which runs the organization queries. Signed-out visitors and the first render no longer fire organization requests, and a different user signing in starts from fresh data. Dashboards were already gated by their loaders.
- [x] F25 [26] `VITE_SERVER_URL` is redundant with a same-origin `/api` (Vite proxy in dev, Vercel services in prod).
  - Status: Covered by the optional add-on A4; the separate server URL stays the default.
- [x] F26 [28] Timestamps without time zone plus `defaultNow()` shift on non-UTC Postgres; set the database to UTC in setup (guarded for missing privileges) or use `withTimezone`.
  - Status: `bootstrap` (F35) sets the database time zone to UTC with `ALTER DATABASE ... SET timezone TO 'UTC'`, through the db package's own `pg` or `postgres` driver. A user who does not own the database gets a warning with the statement to ask the owner for, and bootstrap continues. `withTimezone` was not used: `auth:generate` writes plain `timestamp` columns. A per-connection `TimeZone=UTC` option was not used: PgBouncer-style poolers reject it. Hosted Postgres reached over HTTP (Neon, Prisma Postgres) already runs in UTC and is left alone.
- [x] F27 Turbo `globalEnv` drifts from the apps' env schemas: `VITE_TURNSTILE_SITE_KEY` was missing, so strict env mode built production bundles without the captcha. Generate `globalEnv` from the schemas and make `env:check` fail on missing or stale keys.
  - Status: `create` already built `globalEnv` from the env files; `generate app` (and extra apps in `create`) now add the new app's keys too. `env:check` and `env:check:examples` fail when `turbo.json` misses a declared key or lists one no app declares.
- [x] F28 Next.js forms submitted before hydration fall back to a native GET, putting the 2FA code (or a password) in the URL. Give every form `method="post"` and disable submit until hydrated (`useSyncExternalStore` hook). Found by Playwright, not by unit tests.
  - Status: Every web form posts (`method="post"`) and React auth forms disable submit until hydrated (`src/lib/use-hydrated.ts`).
- [x] F29 Next.js app packages are not `"type": "module"`: tsx scripts with top-level await fail and `import.meta` breaks in Playwright global setup.
- [x] F30 Gitignore patterns for Playwright auth state are root-anchored (`e2e/.auth`) and miss `apps/*/e2e/.auth`; use `**/e2e/.auth/`. The leak was a committed staff session file.
- [x] F31 Knip config: add entries for env schemas, `scripts/*.ts`, the inlang Paraglide config and Playwright global setup; drop `ignoreUnresolved`; ignore `@swc/helpers` in Next apps. Fresh projects report false positives without these.
  - Status: Env schemas were already entries; `packages/i18n/scripts/*.ts` is now an entry (the translate skill's `contract.ts`), and Next apps ignore `@swc/helpers`. Fresh Next, Lingui and Paraglide samples report no knip errors, only the warning-level dependency findings by design. Not done, on purpose: no Playwright global setup is generated; `ignoreUnresolved` stays because route trees are gitignored (F30), so CI runs knip without them; the Paraglide config is an entry since F40.
- [x] F32 Boundaries (architecture lint): browser-safe package entries (`api/file-policy`, `auth/impersonation/client`, admin constants, admin roles) need an allowlist, tests/e2e/coverage/paraglide output must be ignored, and route modules must not be imported by components (put server actions in `src/server/actions.ts`).
  - Status: The rules now ignore tests, e2e fixtures, coverage and compiled message catalogs (Paraglide, wuchale output), so fixtures may import across layers. Components already may not import route modules. The browser-safe entries named here are the reference app's (`api/file-policy`, `auth/impersonation/client`, admin constants and roles); this generator has none of them, and the only client value import of a server package, `auth/client`, is already allowed next to `api/schemas/**`. No server actions are generated, so there is no `src/server/actions.ts` to place.
- [x] F33 Form fields with fixed `id`s collide when a page renders two forms (`id="reason"` twice); derive ids with `useId`.
  - Status: React auth components derive field ids with `useId`; a test rejects fixed `id`/`htmlFor` values.
- [x] F34 Native: Metro config mixes `require` with `import.meta` and fails to load; make the package ESM with `babel.config.cjs`. Drop the Hermes async-arrow Babel plugin once the native app no longer bundles the oRPC client.
- [x] F35 Local setup is many manual steps. Add a root `pnpm bootstrap [postgres-url]` (the reference app has one in `scripts/bootstrap.ts`): create `.env` from each example without overwriting, generate auth secrets, fill local URLs, run `db:push`. Do not name it `setup`: `pnpm setup` is a built-in pnpm command. Do not call `pnpm db:push` from it: turbo marks `db:push` interactive, which fails without a terminal UI; run `drizzle-kit push` (no `--force`) and `db:rls` in `packages/db`. The generated README quick start should be exactly: install, bootstrap, `admin:create`, dev. Verify it in a test on a fresh database.
  - Status: Fresh projects have `scripts/bootstrap.ts`, run as `<pm> run bootstrap [database-url]` (`node` on npm and pnpm, `bun` on Bun). It creates each app's `.env` from its `.env.example` with the generated local defaults and a new `BETTER_AUTH_SECRET`, keeps existing `.env` files (a URL given on the command line still updates their `DATABASE_URL`), sets Postgres to UTC (F26) and runs `db:push` in `packages/db`, which includes the RLS step. The README quick start is install, bootstrap, dev. There is no `admin:create` step yet: that is T2. Varlock and Convex projects get no script. The `hono-trpc-access-pg` build sample runs it on a fresh non-UTC database (`bootstrap` check, needs `BTS_POSTGRES_URL`).
- [x] F36 `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` are required, so the server cannot start in local dev without Stripe. Make them optional with billing disabled, or document placeholder keys (the reference app's bootstrap writes placeholders). With placeholders, creating an organization logs a Stripe authentication error because the plugin tries to create a customer (`createCustomerOnSignUp`/organization customer); the organization is still created. Billing-off mode should skip that call.
  - Status: Both keys are optional. Until both are set, billing is off: no Stripe customer is created on sign-up (organization customers are only created on upgrade in @better-auth/stripe 1.7), and an always-registered `billing-disabled` plugin answers `/subscription/*` and the webhook with 503, so the inferred billing API types stay intact. The README says so.
- [x] F37 Social sign-in buttons render even when no provider keys are set and fail on click. Expose the configured providers and hide unconfigured ones. The reference app uses a build-time `VITE_SOCIAL_PROVIDERS` list (`apps/web/src/lib/social-providers.ts`, used by the sign-in buttons and connected accounts, which still lists already-linked providers so they can be disconnected).
  - Status: The auth server answers `GET /api/auth/social-providers` with the providers whose keys are set (from Better Auth's own provider list), so there is no build-time list to drift. Web and native sign-in show only those; account settings also keep already-linked providers so they can be disconnected. Shared in `src/lib/social-providers.ts` (web) and `lib/social-providers.ts` (native).
- [x] F38 README is the generic Better-T-Stack one (mentions Gemini, Resend, a "Studio", `auth:generate`). Generate it from the selected options: quick start, layout, optional keys and what happens without them, quality gates, go-live checklist.
  - Status: The README already followed the selected options; it now also has an Optional Settings table (each optional variable, its app, what it turns on and what happens while it is empty), Quality Gates (only the scripts the project has, plus `ultracite check`), and a Going Live checklist built from the stack (secret, origins, bundled server URL, migrations, UTC, email, OAuth redirects, Stripe webhook and prices, reCAPTCHA, admins). Getting Started runs `bootstrap` (after `db:start` or `db:local` where the database is local), and the database and auth sections no longer list manual steps that bootstrap does. Fixed on the way: the UI section was printed twice, and runs of blank lines are collapsed. Gemini, Resend and Studio appear only when the matching option is selected.
- [x] F40 Knip reported `packages/i18n/project.inlang/paraglide.config.mjs` as unused.
  - Status: Not a wiring bug: Paraglide 2.x discovers `paraglide.config.{js,mjs,ts,cjs}` in the inlang project itself (the compiled runtimes use the `locale` cookie and the configured strategy). It is now a knip entry, so fresh Paraglide projects report no unused files.
- [x] F39 Email templates export both default and named functions (`noRedundantDefaultExport`); keep only the default. Unused `templates/index.ts` and `components/index.ts` barrels fail knip.

---

## Feature ideas from the reference app (optional add-ons)

Each is a separate, larger task; not started.

- [ ] A1 ZeptoMail email provider with React Email.
- [ ] A2 Cloudflare Turnstile and R2 uploads outside Cloudflare deployments.
- [ ] A3 Mastra on OpenRouter with a workspace credit ledger (append-only, idempotent charges).
- [ ] A4 Same-origin `/api` for the web app (Vite proxy plus Vercel services).
- [ ] A5 Expo WebView shell as an alternative native template. The reference app's `apps/native/lib/*` has a tested version:
  - Navigation rules (unit tested): the web app origin, Stripe Checkout/portal and Turnstile stay in the WebView; iframes (`isTopFrame: false`) always load; other sites open in the in-app browser; mail/phone go to the system; unknown schemes are blocked.
  - `<scheme>://path` (the app's scheme from app.json) and web-app links via Expo Router `+native-intent`; push taps open `additionalData.path`.
  - OneSignal login/logout from a bridge message the web app posts (zod-validated on both sides).
  - Android back walks page history, offline/error screen with retry, splash held until first load, reload on WebView process death.
  - The web app hides social sign-in, account linking and passkeys inside the app (Google blocks OAuth in embedded WebViews).
  - Typing gotcha: react-native-webview 14 types props as `WebViewProps & P` with `P = undefined`, which is `never`; use `WebView<unknown>`.
  - The offline screen overlays the WebView (unmounting it would make retry a no-op); launch links only open same-origin pages.
  - Verify with `expo export --platform android` in CI; screens themselves need a device.

---

## Left out of the upstream 3.49.7 merge

Upstream changes that clash with ours, so the merge kept our version. Each needs its own task to adopt.

- [ ] U1 Alchemy "Website" providers for Cloudflare Next.js and SvelteKit and for Prisma web deploys (upstream commit `2dc74af`). Upstream's version always needs Varlock, and it removes the hooks that our Sentry worker wrapper, local D1 and `generate app` use. It also pins Next.js 16.4.6 on Cloudflare, runs a standalone Prisma server without the Varlock CLI, and unsets `__VARLOCK_ENV` for managed-database migrations; check whether our templates need those three fixes on their own.
- [ ] U2 Starter catalog: `--template <slug>`, 251 starters and the `bts_search_stacks` MCP tool (upstream commit `cf1c74e`). It depends on the removed `examples` option. The idea fits our own team presets; the list does not.
