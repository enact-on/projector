# Projector

Projector is our team's project scaffolding CLI. It generates end-to-end type-safe TypeScript monorepos (web, server, mobile, and shared packages) from a stack you choose, with auth, multi-tenancy, permissions, and quality tooling already wired up.

> **Built on Better-T-Stack.** Projector is a fork of [Better-T-Stack](https://github.com/AmanVarshney01/create-better-t-stack) by [Aman Varshney](https://github.com/AmanVarshney01) and its contributors. The CLI, template engine, stack builder, and most of the templates are their work. We add the features our projects need and merge upstream releases regularly. If Better-T-Stack is useful to you, please star and [sponsor](https://github.com/sponsors/AmanVarshney01) the original project.

## What Projector adds

On top of upstream Better-T-Stack, Projector generates:

- **Multi-tenancy and access control.** Better Auth user types (`--user-roles`), per-type app access enforced on the server, role and permission guards (`adminProcedure`, `orgProcedure`, `permissionProcedure`, `orgPermissionProcedure`) for tRPC and oRPC, and Postgres row-level security for Drizzle (`--rls`). With the `boundaries` addon, a lint rule allows `publicProcedure` only in `packages/api/src/routers/public.ts`, so every other procedure must use a guard.
- **Complete auth flows.** Email verification and password reset by link or code, two-factor, social sign-in, and account settings (change email, set a password, connect or disconnect providers, delete account) on web and Expo.
- **Expo auth screens** for each styling kit (bare, Uniwind, Unistyles): sign-in, verification, password reset, two-factor, settings, and organizations.
- **Several apps per kind** in one project (for example two web apps and an admin app), plus `generate app` and `generate package` to add them later.
- **An example feature** (`example-feature` addon): one complete Projects feature with a table, forms, permissions, translations, seed data and tests, inside a dashboard layout. Copy it to start your own.
- **`generate resource`**: the same shape for your own data. `generate resource --name invoice --fields title:string amount:decimal status:draft/sent/paid` writes the table, API, permissions, screens and tests, and links them into the project.
- **Updates for existing projects.** `update` brings template improvements into a project you created earlier and merges them with your changes through git.
- **CI and agent guidance.** The `github-actions` addon runs every check of the project on pull requests. Every project gets an `AGENTS.md` that tells coding agents its layout, commands and conventions.
- **More addons**: Sentry, PostHog, OneSignal, Turnstile, reCAPTCHA, and more provider integrations.
- **Weekly mutation testing** (`stryker` addon): a scheduled GitHub workflow runs Stryker on the API package and keeps one pull request open listing the code changes no test caught.
- **Hardened templates.** Fixes found by building real apps with the generator: consistent dependency versions across apps, typechecked tests and scripts, lint-clean output, and a `scripts/bootstrap.ts` that creates `.env` files and auth secrets and prepares the database.
- **No referral links** in CLI output.

Upstream's `examples` option (todo and AI demos) is removed.

## Quick start

Projector is not published to npm. Commands such as `npx create-better-t-stack` or `bun create better-t-stack` install **upstream** Better-T-Stack, not Projector. Run it from this repository instead.

Requirements: Bun, Node.js 22 or later, and (for npm workspaces) npm 11.16 or later.

```bash
git clone https://github.com/enact-on/projector.git
```

```bash
cd projector && bun install && bun run build:cli
```

Then, from the folder where the new project should go:

```bash
node /path/to/projector/apps/cli/dist/cli.mjs my-app
```

The CLI asks for each choice. Run it with `--help` to see every flag, or `--yes` to accept the defaults.

Add to an existing project:

```bash
# A complete feature: table, API, permissions, screens and tests
node /path/to/projector/apps/cli/dist/cli.mjs generate resource --name invoice --fields title:string amount:decimal
```

```bash
# Another app sharing the project's API, auth, and UI packages (requires Turborepo, Nx, or Vite+)
node /path/to/projector/apps/cli/dist/cli.mjs generate app --kind frontend --name admin --frontend next
```

```bash
# A new workspace package
node /path/to/projector/apps/cli/dist/cli.mjs generate package --name analytics --env-validation
```

Update a project you created earlier to the current templates (preview it first with `--dry-run`):

```bash
node /path/to/projector/apps/cli/dist/cli.mjs update
```

## Stack options

- **Frontend**: React (TanStack Router, React Router, TanStack Start), Next.js, Nuxt, Svelte, Solid, Astro, React Native (bare, Uniwind, Unistyles), or none
- **Backend**: Hono, Express, Fastify, Elysia, Nitro, fullstack (self), Convex, or none
- **API**: tRPC, oRPC, or none
- **Runtime**: Bun, Node.js, Cloudflare Workers, or AWS Lambda
- **Database and ORM**: SQLite, PostgreSQL, MySQL, or MongoDB, with Drizzle, Prisma, or Mongoose
- **Database setup**: Turso, Neon, Supabase, Prisma Postgres, PlanetScale, MongoDB Atlas, Cloudflare D1, AWS Aurora, Fly, Railway, or Docker
- **Auth**: Better Auth (with organizations, admin, two-factor, passkeys, magic links, email OTP, social sign-in, auth emails) or Clerk
- **Payments**: Polar, Stripe, Autumn, Dodo, Creem, Chargebee, or Commet
- **Email**: React Email, sent through Cloudflare Email Sending or AWS SES
- **i18n**: Lingui, Paraglide, i18next, or wuchale
- **UI**: shadcn/ui with theme presets and a choice of Base UI, Radix UI, or React Aria
- **Monorepo and tooling**: Turborepo, Nx, Vite+, Biome, Oxlint, ESLint + Prettier, Ultracite, Lefthook, Husky, commitlint, strict hooks, dependency-cruiser, Knip, anti-slop Oxlint rules, Stylelint, Vitest, Playwright
- **Observability and product**: Sentry, PostHog, evlog, Axiom, OneSignal
- **AI**: Mastra, assistant-ui, CopilotKit, MCP, Skills
- **Desktop and other targets**: Tauri, Electrobun, PWA, WXT, OpenTUI, Starlight, Fumadocs
- **Cloud provider addons**: Cloudflare (Durable Objects, R2, KV, Queues, Workers AI, and more), AWS (S3, Bedrock, SQS, SNS, EventBridge, and more), Fly, Railway, Neon
- **Deploy**: Cloudflare, AWS, Vercel, Prisma, Hetzner, Fly, Railway, Neon Functions, or Docker

The upstream [Better-T-Stack documentation](https://better-t-stack.dev/docs) describes the shared options. Features listed under [What Projector adds](#what-projector-adds) are documented only in this repository.

## Repository layout

| Path                          | Contents                                                    |
| ----------------------------- | ----------------------------------------------------------- |
| `apps/cli`                    | The CLI: prompts, validation, project creation, setup steps |
| `packages/template-generator` | Template engine and the Handlebars templates                |
| `packages/types`              | Shared schemas and types                                    |
| `apps/web`                    | Upstream documentation site and stack builder               |
| `plugin`                      | Claude Code and Codex plugin (skills, commands, MCP wiring) |
| `docs`                        | Internal notes and follow-up task lists                     |

## Development

```bash
bun install
```

```bash
bun dev:cli
```

Before committing, run formatting, lint, and the CLI tests:

```bash
bun run check
```

```bash
cd apps/cli && bun run test
```

When a push changes templates or generator code, the pre-push hook installs and builds three generated sample projects, including Postgres checks. Copy `.env.example` to `.env` and set `BTS_POSTGRES_URL` to a Postgres user that can create databases. Run the same checks by hand with `bun run test:samples`.

See [`AGENTS.md`](AGENTS.md) for coding conventions, template authoring rules, and commit style.

## Syncing with upstream

We merge upstream Better-T-Stack releases into `main`. When a merge conflicts with our changes, keep the dependency versions and template fixes that we verified by building real apps, and drop upstream changes we don't want (such as referral links).

```bash
git remote add upstream https://github.com/AmanVarshney01/create-better-t-stack.git
```

```bash
git fetch upstream main && git merge upstream/main
```

## Credits and license

Projector exists because of [Better-T-Stack](https://better-t-stack.dev), created by [Aman Varshney](https://github.com/AmanVarshney01) and built by its [contributors](https://github.com/AmanVarshney01/create-better-t-stack/graphs/contributors). Thank you.

Projector is released under the [MIT License](LICENSE), the same license as Better-T-Stack. The original copyright notice is kept in `LICENSE`, as the license requires.
