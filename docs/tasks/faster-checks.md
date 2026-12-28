# Faster and steadier checks in generated projects

Written 2026-12-27 from the experience with one generated project that grew to about 35 packages and 1,100 test files. Checked by reading
main at 7469b2eb. Each task stands alone. Status: `[ ]` open, `[x]` done, `[-]` part done.
All were built on 2026-12-28; each says what was checked on a generated project and what was not.

**Why.** A generated project starts fast. As it grows, some defaults turn into waits of minutes, and people begin to skip the checks. The numbers
below come from that project, on 4 cores.

**Related entries.** `factory-gaps.md` G7 asks for hooks that run every check on each push. In the grown project exactly that became the biggest wait,
about 28 minutes. Build a strict hook profile as in the note below, not as G7 has it. C6 goes with G2 and with item 5 of `real-build-improvements.md`, and
C13 with its item 10.

**A strict hook profile (G7, changed).** Commit: format and lint the staged files, then check the message and the types, and report every fault at once. Push
of a task branch: what the change can break. Push to a shared branch and CI: everything. Built as the `strict-hooks` addon, with Husky or Lefthook; tried with real commits and pushes with both.

| #   | Task                                                   | Kind            | Do it    |
| --- | ------------------------------------------------------ | --------------- | -------- |
| C1  | Hooks: two tools rewrite the same file at once         | bug, to confirm | first    |
| C2  | Hooks: Biome checks the whole repo on every commit     | bug, to confirm | first    |
| C3  | `check-types` of the web app runs a full Vite build    | speed           | first    |
| C4  | Turborepo warns about missing outputs of `check-types` | bug             | with C3  |
| C5  | Incremental type check                                 | speed           | after C3 |
| C6  | ESLint: a cache and bounded memory                     | speed           | next     |
| C7  | Playwright: built app in CI, traces, no hidden flakes  | steadiness      | next     |
| C8  | Playwright: data of its own for each test              | steadiness      | next     |
| C9  | CI: jobs side by side, with a table of times           | speed           | next     |
| C10 | Vitest: share a process where it is safe               | speed           | later    |
| C11 | `.editorconfig` beside `.gitattributes`                | small           | any time |
| C12 | `check:setup`: what is missing on this machine         | feature         | later    |
| C13 | Generated projects are tested on Windows               | tests           | later    |

Paths are below `packages/template-generator` unless they start with `apps/`.

---

## Bugs

### C1 [x] Hooks: two tools rewrite the same file at once

**Status:** Jobs now run one after another. Before, with a large staged file, 3 of 4 commits with Oxlint and Oxfmt came out wrong; small files passed only by timing. After: 20 of 20 small and 2 of 2 large files right with ESLint and Prettier.

`templates/addons/lefthook/lefthook.yml.hbs` sets `parallel: true` for `pre-commit`. With `eslint` the jobs `eslint --fix` and `prettier --write` then run at
the same time on the same staged files, and both have `stage_fixed: true`. `oxlint --fix` and `oxfmt --write` do the same. The last one to write wins, so a
repair can get lost or a half-repaired file can be committed.

- **Change:** run the linter first and the formatter after it, for example with a `piped` group. Jobs that change nothing may stay parallel.
- **Done when:** a staged file with a lint fault that can be repaired and bad formatting comes out right in 20 of 20 commits.

### C2 [x] Hooks: Biome checks the whole repo on every commit

**Status:** Confirmed: the unrelated file was not only rewritten but also staged into the commit. After: it stays as it was.

`apps/cli/src/helpers/addons/addons-setup.ts` writes `"biome check --write ."` for `lint-staged`. lint-staged adds the staged files behind the command, so the `.`
makes Biome go through the whole repo. It can also rewrite files that are not part of the commit.

- **Change:** drop the `.` and add `--no-errors-on-unmatched`, as the lefthook template already does.
- **Done when:** a commit of one file leaves another badly formatted file as it was.

### C4 [x] Turborepo warns about missing outputs of `check-types`

**Status:** `turbo.json` has an entry with outputs for each package that runs a bare `tsc -b` (`@app/api#check-types`). No warning with web, admin and server, twice in a row.

With oRPC, `src/processors/turbo-generator.ts` sets `outputs: ["dist/**"]` for `check-types` in every workspace. Only those that run `tsc -b` write a `dist`. All
others print `no output files found for task …#check-types` on every run, which hides real warnings.

- **Change:** set the outputs only for the packages that emit declarations.
- **Done when:** `check-types` of a project with oRPC, web, admin and server prints no such warning, twice in a row.

## Speed

### C3 [x] `check-types` of the web app runs a full Vite build

**Status:** `scripts/generate-routes.mjs` loads the Vite config, and the router's own plugin writes the tree, so the options cannot drift from `dev` and `build`. It takes 0.6 s and gives the same file, so it runs on each check instead of tracking which route files changed. Works in a fresh clone; a link to a missing route is reported.

The templates `frontend/react/tanstack-router` and `tanstack-start` have `"check-types": "… vite build && tsc --noEmit"`. The build only has to
write the route tree. Everybody who checks types, in the hook or in CI, waits for a complete bundle first.

- **Change:** generate the route tree alone, with the router's own generator or its CLI, and only when a route file came, went or was renamed.
- **Done when:** `check-types` works in a fresh clone without a build and finds a link to a route that does not exist.

### C5 [-] Incremental type check

**Status:** Part done. `tsc --noEmit` starts from its last run (`node_modules/.cache/tsc`), and `.env` files are inputs of the build and test tasks instead of `globalDependencies`, so changing one keeps the type cache. A fault in `packages/api` or `packages/ui` alone is reported in every app.

Studied 2026-12-28 on generated projects, with TypeScript 7.1.2 beside 6.0.3:

- **Declarations instead of sources** gain almost nothing in a new project: the web app's check reads 3,400 lines of project code and 334,000 lines of library types. The oRPC packages are read as declarations already; tRPC, `ui`, `email` and `i18n` are not, and that only pays off in a grown project.
- **TypeScript 7** checked every workspace about 6 times faster (web app 0.8 s instead of 4.5 s) and found the same faults that were put in on purpose, at the same places. That helps every project, so it is the better next step.
- **Before switching:** both versions install a command named `tsc`, so with hoisted installs (npm, Bun) it is not defined which one runs. TypeScript 7 also refuses to write the declarations of `packages/db` (TS2883: the type of `createDb` needs a written return type). `vue-tsc`, `svelte-check`, `astro check` and typescript-eslint still need version 6.

**Open, for a decision:** make TypeScript 7 the checker of generated projects.

Each workspace runs `tsc --noEmit` from the start, and checks the sources of the packages it uses again. With 35 packages that took 168 s. One
incremental run with project references took 27 to 40 s, and 2 to 3 s when nothing had changed.

- **Change:** a root `check-types` that checks each package once and lets the others read its declarations. Keep the build info in `node_modules/.cache`.
- **Study first:** the native TypeScript compiler, side by side with version 6, which typescript-eslint still needs. In that project both found the same 11 faults
  that were put in on purpose.
- **Watch out:** a changed `.env` file must not empty the cache of the type check.
- **Done when:** a type fault in a package is reported in every package that uses it, also when only the first one changed.

### C6 [x] ESLint: a cache and bounded memory

**Status:** `--cache --cache-strategy content` for both tools: 3.5 s, then 1.2 s. A change in the ESLint config checks everything again. One process for each package stays with G2.

`apps/cli/src/helpers/addons/eslint-setup.ts` writes `eslint . && prettier --check .` for `check:ci`, without a cache. The generated rules need no types, so this is
fast today. The grown project had added typed rules: about five minutes, and out of memory at 4 GB in one process.

- **Change now:** `--cache --cache-strategy content` for ESLint and Prettier. That is safe as long as no rule needs types.
- **Change with G2 (strict preset):** one process for each package, and no plain cache. A typed rule can change its result in a file that did not change.
- **Done when:** the second run of `check:ci` is clearly faster than the first, and a change in the ESLint config makes it check everything again.

### C9 [x] CI: jobs side by side, with a table of times

**Status:** Two jobs, `checks` and `tests`. The browser tests run in `tests`, and the build moves there with them, so the app is built once (`E2E_SKIP_BUILD`). Measured on a clean clone of a small Next.js project: the wait went from 53 s to 35 s, both jobs together from 65 s to 62 s. A project without Playwright gets a second install that it did not have before. Not run on GitHub yet.

When `verify:fresh` exists, `src/processors/github-actions.ts` puts all checks and the build into one job and one step. A failure means reading one long
log, and the wait is the sum of all parts.

- **Change:** one job for the tests and one for everything else, both started at once. Write a table with each check and its time to `$GITHUB_STEP_SUMMARY`. Keep
  `verify:fresh` as the local command for a clean clone.
- **Also:** say in the generated README that a workflow that is switched off on GitHub checks nothing.
- **Watch out:** a second job installs again, so compare the CPU minutes too, not only the wait.
- **Done when:** a red check is named in the summary, and the whole workflow is not more expensive than before.

### C10 [x] Vitest: share a process where it is safe

**Status:** Two projects, `shared` and `isolated`, in each `vitest.config.ts`; passes in 5 random orders with a `vi.mock` file beside plain ones. Only the text of the test file counts: a `vi.mock` inside an imported helper is not seen. Workers: half the logical cores on x64, all on ARM, because Node cannot tell physical cores.

Vitest starts each test file with a clean state. For 125 files without a database that took 56 s; with a shared process 16 s, with the same 1,164 tests passing.

- **Change:** two projects in each generated `vitest.config.ts`: `isolate: false` for plain unit tests, and the default for files with `vi.mock`, fake timers or a
  changed global. Find those by their text, so that nobody has to keep a list.
- **Watch out:** set the workers by physical cores. On a laptop with 4 real and 8 logical cores, 8 workers made tests pass their time limits.
- **Done when:** the generated tests pass in several random orders, and a new test with `vi.mock` lands in the isolated project by itself.

## Steadiness

### C7 [x] Playwright: built app in CI, traces, no hidden flakes

**Status:** `retries: 0`, the built app in CI, `retain-on-failure`, and an HTML report beside the GitHub one (the upload step had nothing to upload before). A test that fails every second time made the run red, with its trace in the report. A hosted deploy target and desktop shells still test the dev server.

In `src/processors/testing.ts` the generated config uses the dev server in CI too, with one worker and two retries. A dev server builds a page on its first visit, so
the first test of each page is slow and can pass its limit. The retries then turn that into green, and nobody learns of it.

- **Change:** in CI, build the app and start the built one. Allow more workers. Set `retries: 0`, or set `failOnFlakyTests` in CI so that a test that passes only
  on its second try is a failure. Use `trace: "retain-on-failure"`, because `on-first-retry` records nothing without retries.
- **Done when:** a test that fails every second time makes CI red, and the report has its trace.

### C8 [x] Playwright: data of its own for each test

**Status:** 60 of 60 with 6 workers (20 rounds) on TanStack Router with verified emails, and on Next.js with the example feature and the rate limit on. Each test has an address of its own (`X-Forwarded-For`), for the page's requests too. Left out where a test cannot sign up on its own; the list is in `options.mdx`.

The browser tests have no pattern for data. Projects then share a few seeded people, and tests break each other as soon as they run side by side. In that
project 165 of 1,125 tests were red; with data of their own and built apps it was 1 or 2.

- **Change:** with auth and a database, generate `e2e/fixtures.ts` with `test.extend`: a new user for each test, with an organisation when that addon is chosen, signed in
  through the API. The `example-feature` addon uses it as the example.
- **Watch out:** many sign-ins from one address can reach the rate limit. Do not switch the limit off for the tests.
- **Done when:** the generated browser tests pass 20 times in a row with 6 workers.

## Set-up and Windows

### C11 [x] `.editorconfig` beside `.gitattributes`

**Status:** Every formatter the addons set up indents with 2 spaces, so the file is the same for all. Not tried in an editor on Windows.

`templates/base/_gitattributes` keeps LF in git on every platform. Nothing tells the editor, so a new file on Windows can still be written with CRLF.

- **Change:** add `templates/base/_editorconfig` with `end_of_line = lf`, `charset = utf-8`, `insert_final_newline = true` and the indent of the chosen formatter.
- **Done when:** the formatter's check passes on a file that an editor made on Windows.

### C12 [x] `check:setup`: what is missing on this machine

**Status:** Exit 0 after `bootstrap`; names each part that was taken away. A missing test browser is a note, because `bootstrap` does not install one. Generated where `bootstrap` is.

A person with a new machine learns one fault at a time: the Node version, the package manager, the database, a missing `.env`, the test browser.

- **Change:** a script that checks all of them in a few seconds, changes nothing, and prints the repair for each. When a tool is installed twice, it names the copy
  that is used and the newer one behind it in the PATH.
- **Also:** warn when the shell already holds a name from `.env.example`, such as `DATABASE_URL`. It could belong to another project.
- **Done when:** it ends with exit 0 after `bootstrap`, and names each part that is taken away.

### C13 [-] Generated projects are tested on Windows

**Status:** `.github/workflows/windows.yaml`, weekly and on a release pull request. It passes `actionlint` but **has not run**: start it by hand once after the merge. No generated script compares a path that needed the change.

Scripts and tests that compare paths with `/` fail on Windows, or worse, stay green and find nothing.

- **Change:** run one generated sample with its `check:ci` and tests on `windows-latest`, once a week and before a release. Add the script tests that item 10 of
  `real-build-improvements.md` names. In generated scripts, turn `\` into `/`
  before a path is compared.
- **Watch out:** tests of signals, file permissions and `O_NOFOLLOW` cannot pass on Windows. Mark them as such, and keep them in the Linux job.
- **Done when:** the sample passes on Windows.

---

## Also found

- [ ] tRPC with `--email-renderer react-email` and `auth-emails`: `check-types` of a new project fails (TS6142 in `packages/api`, TS2875 in `apps/server`), because both read the email templates' sources with their own JSX settings. Not caused by this list.
