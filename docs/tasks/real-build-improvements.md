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

### 1 [ ] Each app serves its own sign-in on its own host

Open: a design decision, not a fix. Today every client app signs in through the API server's `/api/auth`, so the session
cookie belongs to the API host and every app shares it. Per-app access already exists: with `--user-roles` and
`APP_ORIGINS`, a user type kept out of an app cannot sign in there and its session reads as signed out there (the
`access-runtime` build probe checks this). What the report asks for is stronger: separate sessions, so a session made
in one app never opens another, even for a user every app admits.

That needs a Better Auth instance per app (mounted at the app's own `/api/auth`, its own secret and cookie prefix, so a
cookie from one app fails the other's signature check) and API calls that reach the API through the app or carry the
app's session. It is the same piece of work as T2 in `template-followups.md` (the staff console's separate auth
instance, `ADMIN_AUTH_SECRET`, its own cookie prefix), and should be designed with it. Check: an e2e test that a
session from app A is refused by app B.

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

### 9 [ ] Database roles worth generating

Open: a feature, and most of it is G5 in `factory-gaps.md`. Today `--rls` creates one `app_tenant` role (`NOLOGIN`),
grants it to the app's own login, and the app's login owns the tables, so queries outside `withTenant` see every row;
there is no `FORCE ROW LEVEL SECURITY`, and bootstrap applies the schema with `db:push`. The report's model as an
option of `--rls` (or a `--db-roles` option):

- an owner login for migrations with `CREATEROLE CREATEDB` only;
- one login per process (each API, each auth instance, the worker), `NOINHERIT NOSUPERUSER NOBYPASSRLS`, granted only
  its own roles `WITH INHERIT FALSE, SET TRUE` (Postgres 16 or later), so code cannot `SET ROLE` to another process's
  role;
- tables owned by a `NOLOGIN` role that reads nothing, `FORCE ROW LEVEL SECURITY` on every table, default privileges
  revoked, security-definer functions with a fixed `search_path`;
- one query path that sets the role and session context with `SET LOCAL` inside a transaction (`withTenant` already
  uses `SET LOCAL ROLE`);
- migrations only for any database an app uses: bootstrap would apply generated migrations instead of `db:push`.

Check: a catalog test of each login's attributes and grants, and an attack test that `SET ROLE` to a foreign role is
refused.

### 10 [x] Windows (Git Bash) in generated scripts

Nothing generated was affected: no generated script passes a git `rev:path` argument or deletes through a variable
path. The generated scripts (`bootstrap`, `verify:fresh`, `env:check`) are Node scripts, and the ones that run commands
use the platform shell (cmd.exe on Windows), not Git Bash. This repository's own pre-push script spawns `git` directly,
which Git Bash does not rewrite. Its two smoke scripts deleted through `rm -rf "$dir"`; they now use `"${dir:?}"`
(ddebcd2, test 8aec360).

Not done: a Windows CI job. It could not be tried from here; it would run the tests that execute the generated scripts
(`bootstrap-script`, `verify-fresh`, `env-check-addon`, `production-default`) on `windows-latest`.

### 11 [ ] Open question: Azure deploy, staff console, worker with a job queue, per-app auth

For a decision. The staff console and per-app auth instances are T1 and T2 in `template-followups.md` (and item 1
above). A worker app is already possible as a second backend in `--apps`; a job queue for it (pg-boss on Postgres)
would fit as an addon. An Azure deploy target (Container Apps with Bicep) is the largest of the four and has no
precedent here yet.

---

## Also found

- [ ] With a shadcn preset, `create` rejects a second backend app: `--apps` with a TanStack Router app, a Hono API and
      a `worker` Hono app and `--shadcn-preset nova` fails with "apps/worker: shadcn theming requires a React web
      frontend", and without the preset a non-interactive run asks for it. The report's stack (with its worker) cannot be
      created non-interactively.
