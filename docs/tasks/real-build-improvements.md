# Improvements from a real build

Source: a multi-app product (a TanStack Router web app, two Next.js apps, a Hono API and a worker on Postgres, Better
Auth, Drizzle, Playwright) built from a Projector 3.49.6 scaffold on Windows 11 with Git Bash, December 2026, by several
agents working in parallel git worktrees. The report gave what happened, a proposed fix and a check for each item.

Each item was checked against what this repository generates on 2026-12-18 (main at ce3dc47): the report's stack was
generated with pnpm (web on TanStack Router, `admin` and `staff` on Next.js, Hono on Node, Drizzle and Postgres, Better
Auth with organization and admin, `--rls`, Vitest, Playwright, ESLint, Husky, env-check), installed and run against
Postgres 16 as a login with `CREATEDB CREATEROLE` and no superuser rights. Status: `[ ]` open, `[x]` done, `[-]` does
not apply to generated projects. Each fix landed test first, one commit for the test and one for the fix.

---

### 1 [x] Each app has its own sign-in

Done as `--separate-sessions` in 941eb8c (tests fa091b7, 563ad62). Each web app after the first gets its own Better
Auth instance on the API server, mounted at `/api/<name>-auth`:

- cookies named after the app (`admin.session_token`), signed with a secret derived from `BETTER_AUTH_SECRET` and the
  app's name (HMAC), so a cookie from one app fails the other's signature check;
- only that app's origin trusted, so a sign-in posted from another app is refused;
- `authFor(headers)` in `apps/server/src/services.ts` gives API procedures the session of the app the request's
  `Origin` names (the first web app's otherwise);
- the app's auth client gets the `basePath`; apps come from `APP_ORIGINS`, which `generate app` extends.

Users, accounts and organizations stay shared; each app has its own sessions in the one table. The first web app keeps
`/api/auth` and `BETTER_AUTH_SECRET` itself. The option sits with user types in the prompts, `--apps` and `bts.jsonc`,
and is documented in `options.mdx`. Checked: the `hono-trpc-app-sessions` build sample boots the server and, in one
browser holding both apps' cookies (as a browser does for the API host), shows each instance reads only its own
cookie, rejects the web cookie renamed for the admin app, refuses sign-in from the other app's origin, routes API calls
by the sending app, and keeps the admin session after the web app signs out.

Decided differently from the report: the instances live on the API server, not on each app's host, so SPA apps (which
have no server) get it too. Every app's cookie still belongs to the API host; what keeps the apps apart is each
cookie's name and signing secret, not its domain.

Left:

- Hono on Bun or Node only (Express, Fastify, Elysia, Workers and Vercel servers mount auth differently), web apps
  only (no native app), and not with `--portless` (apps are mapped by origin in `APP_ORIGINS`).
- A separate `ADMIN_AUTH_SECRET` and `admin_*` tables, as T2 in `template-followups.md` asks for the staff console:
  derived secrets give the same separation unless `BETTER_AUTH_SECRET` leaks, and rotating it signs every app out.
- Passkeys and invitation links still use the first web app's origin.
- Found on the way: build probes pass `bun test`'s `NODE_ENV=test` to the servers they start, and Better Auth skips its
  origin checks under a test environment. The new probe starts the server with `NODE_ENV=development`; the
  `access-runtime` probe still runs with `test` (its checks do not depend on the origin check).

### 2 [x] Bootstrap writes env keys that are missing

Fixed in c67cf9d (test 2c35c60); a154856 keeps the script within Ultracite's limits. An existing `.env` keeps every value it holds; bootstrap appends the keys its
`.env.example` gained since (the example's value, else the local default or a new secret) and fills empty keys it has
a value for, so a `.env` copied from the example by hand also works. It keeps the file's line endings (CRLF on Windows)
and prints key names only. The README says to rerun it after a pull. Checked: the bootstrap test adds two keys to an
example and hand-copies another app's example; a regenerated sample with a hand-copied `apps/server/.env` got its
secret, URLs and database address filled, pushed its schema and passed `env:check`.

### 3 [x] A fresh clone passes the checks in a documented order

- `verify:fresh` added in d00c378 (tests 43340c2, 8f9551d; lint fixes in a154856): projects with bootstrap get `scripts/verify-fresh.ts`,
  which needs nothing installed to start. It installs from the lockfile, starts the local database (`db:start` or
  `db:local`, or uses the URL given), runs bootstrap (retrying while the database starts), then every check in the root
  `package.json`, `check-types` first, then lint, `env:check`, tests and build. It reads the scripts when it runs, so
  checks added later are included. `test:e2e` (needs a browser) and `i18n:check` (fails until the other locales are
  translated) are left out. The README's Quality Gates list it. Checked: the `tanstack-router-hono-quality-tooling`
  build sample (SQLite, so it runs in CI without a database server) removes its `.env` files and database and requires
  `verify:fresh` to pass.
- Copying `.env.example` by hand no longer breaks bootstrap (item 2), and the README says there is no need to.
- Found on the way, fixed in 3e3f993 (test 3193812): `env:check` failed on every fresh multi-app project, because the
  wiring that lets the API server accept an extra app's origin added `ADDITIONAL_CORS_ORIGINS` to the server's `.env`,
  `.env.example` (with a value) and `turbo.json` but not to `env.schema.ts`.
- Not reproduced: lint did not need `check-types` first. The generated ESLint config is not type-aware, and `eslint .`
  passes on a fresh clone with no type files built. Generated projects have no pre-push hook and no CI workflow to
  reorder (G6 and G7 in `factory-gaps.md`); the README's Quality Gates already put `check-types` first, and so does
  `verify:fresh`.

### 4 [x] E2E ports that parallel worktrees do not share

Fixed in cc13054 (tests cf42c18, 6379ce2). Each app's Playwright config reads `E2E_PORT_OFFSET` and starts the
framework's own dev command on the app's port plus the offset, Vite-based servers with `--strictPort`. CI never reuses
a server it did not start (as before), and Playwright stops a run whose port is taken. The command comes from the app's
dev script, so an app whose dev script Alchemy took over (`dev:bare`) now starts at all; before, Playwright ran a `dev`
script that did not exist. Portless projects keep their named address. Checked: the `e2e-ports-worktrees` build sample
makes a second checkout beside the project and runs both web apps' Playwright suites at once with offsets 0 and 100;
before the fix the second run was served by the first checkout's server on port 3001. A run whose port another server
holds fails within seconds, and the extra Next.js app moves with the offset.

Left: Playwright starts only the app under test, not the API server it calls (still the URL in the app's `.env`). One
root Playwright config that starts every server is G11 in `factory-gaps.md`.

### 5 [-] ESLint runs out of memory under CI=true

Not reproduced in a generated project. The `eslint` addon's config is not type-aware (`tseslint.configs.recommended`,
no `projectService`) and reads nothing from `CI`; on the report's stack `CI=true eslint .` exits 0 in about 2 seconds,
the same as without `CI`. The out-of-memory run is most likely factory's strict, type-aware layer (G2) linting every
package in one process. When a strict preset lands here, run type-aware lint per package through the task runner.

### 6 [-] Test time limits sized for database suites

Does not apply yet: generated projects ship no database test suites, and their Vitest configs keep Vitest's defaults.
The 15 s and 30 s limits were the product's own. Do it with the first generated database tests (F21 and T2 in
`template-followups.md`): their own Vitest project, limits from measured run times.

Status 2026-12-25: the example feature and `generate resource` ship database tests on PGlite. Their only raised limit is 60 seconds for creating the database.

### 7 [-] The test world ends its own connections only

Does not apply: no generated code ends database backends. This repository's own build probes drop their databases
`WITH (FORCE)` only on databases their login created, and they pass as a login with no superuser rights (checked with
`CREATEDB CREATEROLE` only).

### 8 [x] Production is the default when nothing is set

Fixed in e454d89 (tests fcfdd4f). Development-only behaviour now needs `NODE_ENV` to name a local environment
(`development` or `test`), not merely not to be `production`:

- Better Auth turns rate limits on only when `NODE_ENV` is `production`, so a server deployed without it ran with no
  auth rate limits. The generated config sets `rateLimit.enabled` itself, trusts the Expo development origins only
  locally, and prints auth emails instead of sending them only locally. `packages/auth/src/lib/environment.ts` reads
  `NODE_ENV` when needed, after the server has loaded `.env` (Better Auth fixes its own `isProduction` when its module
  loads, which can be earlier).
- A standalone API server's local `.env` names its environment (`NODE_ENV=development`), listed empty in `.env.example`
  and declared as an optional key, so bootstrap fills it on a fresh clone. The Docker Compose server service sets
  `NODE_ENV=production` over the `.env` it loads; Docker images never contained `.env`.
- Next.js apps read an unset `NODE_ENV` as production.

Checked: the `production-default` build probe starts the built server with `NODE_ENV` unset everywhere; six failed
sign-ins all returned 401 before the fix and are rate-limited (429) after it. Unit tests run the email guard under
each `NODE_ENV` value and load a Next.js app's env module without one.

Left as they were: varlock projects (their schema defaults `NODE_ENV` to `development`; changing it needs local
development to set it another way), Cloudflare Workers (no `NODE_ENV` locally either; emails opt in with
`AUTH_EMAIL_DEV_LOG`), and telemetry sample rates, which pick 100% sampling when `NODE_ENV` is unset but allow nothing.

### 9 [x] Database roles worth generating

Done in c5b3ccb (tests 93494ec, f392bc0) as the behaviour of `--rls`, which now fails closed:

- Two connections in the server's `.env`: `DATABASE_OWNER_URL` (the owner: `drizzle-kit` and `db:rls`) and
  `DATABASE_URL`, the server's own login (`<database>_server`). `create` and `bootstrap` derive the login's URL from the
  owner's with a password made per clone; a provider's URL (Neon, Supabase, Docker) moves to the owner key. The
  deployed server needs only `DATABASE_URL`; the owner key is optional in its env schema.
- `db:rls` runs before (the policies name the roles) and after each `db:push`, `db:migrate` and `db:migrate:deploy`,
  in one transaction as the owner. It creates `app_tenant`, `app_system` and the login with the URL's password:
  `NOSUPERUSER NOBYPASSRLS NOINHERIT NOCREATEDB NOCREATEROLE`, granted the two roles `WITH INHERIT FALSE, SET TRUE`
  on Postgres 16 or later (plain grants to the `NOINHERIT` login before that), and refuses a login that is the owner,
  has other memberships or the wrong attributes.
- Tenant tables get `FORCE ROW LEVEL SECURITY` and no rights for the login: a query outside `withTenant` fails with
  a permission error instead of returning every row. The other tables are the login's directly.
- `withSystem(db, reason, fn)` switches to `app_system`, whose policy on each tenant table sees every row: the named
  way across tenants for jobs, with the reason in the transaction's `app.system_reason`.

Checked: the `hono-trpc-access-pg` sample runs `bootstrap` (login created, schema pushed, the login connects), then
the access probe with the server connected as its login, plus a catalog test of the login's attributes and grants
(`inherit_option` false, `set_option` true, nothing else), `relforcerowsecurity`, and an attack test with the login's
own connection: reading a tenant table and `SET ROLE` to the owner or `pg_read_all_data` fail with 42501, a tenant
transaction without an organization sees nothing, a system one sees every row. The owner itself sees no tenant rows
without an organization set. All as a login with `CREATEDB CREATEROLE` and no superuser rights.

Left:

- One login per process covers the server only. Another backend app (a worker) gets its own login by running
  `db:rls` with its `DATABASE_URL`; bootstrap does not write one for it yet.
- Tables are owned by the owner login, not a `NOLOGIN` owner role; `FORCE ROW LEVEL SECURITY` binds it anyway.
- Default privileges and security-definer functions: none are generated, so nothing is revoked or pinned yet.
- Bootstrap still applies the schema with `db:push`, not generated migrations.
- The Docker Compose deploy's server still connects as `postgres`, a superuser, which ignores row-level security.
- The branded `TenantId`, shared query filters and a generated isolation test from G5 in `factory-gaps.md`.
- A `DATABASE_URL` already in the shell's environment wins over `.env` (dotenv does not override); `db:rls` now says
  so when that URL has no login in it. This container sets one (`file:./data/demo.db`); the probes ran without it.

### 10 [x] Windows (Git Bash) in generated scripts

Nothing generated was affected: no generated script passes a git `rev:path` argument or deletes through a variable
path. The generated scripts (`bootstrap`, `verify:fresh`, `env:check`) are Node scripts, and the ones that run commands
use the platform shell (cmd.exe on Windows), not Git Bash. This repository's own pre-push script spawns `git` directly,
which Git Bash does not rewrite. Its two smoke scripts deleted through `rm -rf "$dir"`; they now use `"${dir:?}"`
(ddebcd2, test 8aec360).

Not done: a Windows CI job. It could not be tried from here; it would run the tests that execute the generated scripts
(`bootstrap-script`, `verify-fresh`, `env-check-addon`, `production-default`) on `windows-latest`.

### 11 [ ] Open question: Azure deploy, staff console, worker with a job queue, per-app auth

For a decision. Per-app auth is item 1 (`--separate-sessions`). The staff console is next: T1 and T2 in
`template-followups.md`, which also list what to decide first. A worker app is already possible as a second backend
in `--apps`; a job queue for it (pg-boss on Postgres) would fit as an addon, and would use `withSystem` to list work
across tenants. An Azure deploy target (Container Apps with Bicep) is the largest of the four and has no precedent here
yet.

---

## Also found

- [ ] With a shadcn preset, `create` rejects a second backend app: `--apps` with a TanStack Router app, a Hono API and
      a `worker` Hono app and `--shadcn-preset nova` fails with "apps/worker: shadcn theming requires a React web
      frontend", and without the preset a non-interactive run asks for it. The report's stack (with its worker) cannot be
      created non-interactively.
