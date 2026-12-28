# Open work

Start here in a new session. Last updated 2026-12-28.

## Next: the staff admin app

T1 and T2 in [template-followups.md](./template-followups.md#t1--mark-one-app-as-the-admin-app). Today an admin app is a copy of the customer app. The brief there has what to build on, the order to build it in and the questions to settle first.

T4 in the same file is the study for roles and permissions edited in the app and stored in the database. Read it before designing staff roles: it lists two ways Better Auth's own version lets someone raise their rights.

## Recently finished

| What                                                                                                                 | Where to look                                                           |
| -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `example-feature` addon: a Projects feature with table, forms, permissions, seed data and tests, in a sidebar layout | `templates/addons/example-feature`, `src/processors/example-feature.ts` |
| `generate resource`: the same slice for any record                                                                   | `templates/resource`, `src/generators/resource`                         |
| `github-actions` addon, `AGENTS.md` in every project, read-only `check:ci`                                           | `src/processors/github-actions.ts`, `src/processors/agents-md.ts`       |
| `update`: merges template changes into an existing project                                                           | `apps/cli/src/helpers/core/template-update.ts`, `update-handler.ts`     |
| Faster checks: `strict-hooks` addon, `check:setup`, own test users, CI in two jobs, incremental types                | [faster-checks.md](./faster-checks.md), `src/processors/playwright.ts`  |

`templates` and `src` are in `packages/template-generator`. The user documentation is `apps/web/content/docs/cli/{options,generate,update}.mdx`.

## Not checked yet

- The generated CI workflow has not run on GitHub. It passes `actionlint`, and its command, `verify:fresh` with a database URL, was run locally in both halves.
- `.github/workflows/windows.yaml` has never run. Start it by hand once (Actions, Windows, Run workflow).
- `update` was tested on generated projects with typical edits, not on a real team project. Try `update --dry-run` on one.
- On Cloudflare, the generated infra binds `EMAIL` to the Worker but no `EMAIL_FROM`. Seen in the code, not confirmed with a deploy.
- Next.js with `tauri` or `electrobun` and `auth-organization`: `accept-invitation/[id]` is a dynamic route in a static export, which Next.js normally refuses. The example feature is blocked on that combination; the invitation page is not.

## Small follow-ups

- [ ] `update` still generates for extra apps listed in `bts.jsonc` after someone deletes their folder. Their files stay deleted, but `AGENTS.md` lists them and their wiring stays.
- [ ] After a squash merge, `update` starts from the original commit again and can repeat conflicts that were already resolved. It would need the last generated version stored somewhere other than git history.
- [ ] `generate resource`: no relations between resources, no filter on choice fields, and one stack only (Next.js, oRPC, Drizzle, Postgres, organizations).
- [ ] `/dashboard` got basic styling for Better Auth on Next.js only. The other frontends still show an unstyled heading.
- [ ] Pin the actions in the generated workflow by commit SHA (rest of G6 in [factory-gaps.md](./factory-gaps.md)).

## The other lists

- [faster-checks.md](./faster-checks.md): hooks, type checks, tests and CI that stay fast in a grown project. Open there: TypeScript 7 as the type checker (C5, for a decision), and a type error with tRPC and React Email.
- [template-followups.md](./template-followups.md): the admin app, fixes from a reference app build, optional addons, and what the upstream merge left out.
- [factory-gaps.md](./factory-gaps.md): quality gates the factory plugin adds that Projector could generate.
- [real-build-improvements.md](./real-build-improvements.md): findings from a real build.

Also wanted, with no task yet: team presets (a saved stack a team starts from; the idea behind U2 in `template-followups.md`) and publishing Projector to npm, so commands do not need a path to a clone.

## Working on templates

- After changing a template or generator source, run `bun run build` in `packages/template-generator`, then `bun run build:cli`. `src/templates.generated.ts` is committed.
- Run the tests on Node 24 with npm 11.16 or later, and without `DATABASE_URL` in the environment. An older npm fails three CLI tests for no other reason.
- One build sample, from `apps/cli`:

  ```bash
  BTS_BUILD_SAMPLES=1 BTS_BUILD_SAMPLE_FILTER=next-hono-example-feature BTS_POSTGRES_URL=<url> bun test test/generated-builds.test.ts --timeout 2400000
  ```

  `BTS_SMOKE_DIR` sets where projects are generated. `BTS_REQUIRE_BROWSER=1` makes the browser checks mandatory, and `BTS_CHROMIUM_PATH` names a browser to use. Samples with a Hono server on Node use port 3000, so do not run two of those at once.

- Generated code has to pass every linter: compare a new project with `biome`, `oxlint`, `eslint` and `anti-slop`. Do not restyle shadcn components; `@shadcn/lint` rejects it.
- Text in shared templates goes through the `msg` and `msgText` helpers (`src/core/message-helpers.ts`), which write `t("…")` for i18next and plain text otherwise.
- A new option must be stored in `bts.jsonc` and read back in `update-handler.ts`. Otherwise `update` generates the project without it and offers to remove its code.
