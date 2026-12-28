# Create Better-T-Stack CLI

A modern CLI tool for scaffolding end-to-end type-safe TypeScript projects with best practices and customizable configurations

## Sponsors

<p align="center">
<img src="https://sponsors.better-t-stack.dev/sponsors.png" alt="Sponsors">
</p>

![demo](https://cdn.jsdelivr.net/gh/amanvarshney01/create-better-t-stack@master/demo.gif)

## Quick Start

Run without installing globally:

```bash
# Using bun (recommended)
bun create better-t-stack@latest

# Using pnpm
pnpm create better-t-stack@latest

# Using npm
npx create-better-t-stack@latest
```

Follow the prompts to configure your project or use the `--yes` flag for defaults.

## Requirements

- Node.js 22 or newer to run the CLI with Node.js. The selected framework may require a newer release; the CLI checks the exact stack before writing files.
- Bun 1.4 or newer is recommended. Bun 1.2.14 remains the minimum because generated workspaces use dependency catalogs.
- pnpm 10.26.0 or newer when using pnpm (catalogs and `allowBuilds`).
- npm 11.16.0 or newer when using npm (`allowScripts`).

Docker Compose 2.24 or newer is required by generated Docker stacks. Git, Rust, Docker,
and platform SDKs otherwise remain optional and are only needed when you use their corresponding
generated commands.

## Features

| Category                 | Options                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **TypeScript**           | End-to-end type safety across all parts of your application                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| **Frontend**             | • React with TanStack Router<br>• React with React Router<br>• React with TanStack Start (SSR)<br>• Next.js<br>• SvelteKit<br>• Nuxt (Vue)<br>• Solid (SSR)<br>• Astro<br>• React Native bare Expo<br>• React Native with Uniwind (via Expo)<br>• React Native with Unistyles (via Expo)<br>• None                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **Backend**              | • Hono<br>• Express<br>• Elysia<br>• Fastify<br>• Nitro<br>• Self (fullstack inside the web app)<br>• Convex<br>• None                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **API Layer**            | • tRPC (type-safe APIs)<br>• oRPC (OpenAPI-compatible type-safe APIs)<br>• None                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| **Runtime**              | • Bun<br>• Node.js<br>• Cloudflare Workers<br>• AWS Lambda<br>• None<br>AWS server compute: Fargate, Lambda, EC2, or EKS                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| **Database**             | • SQLite<br>• PostgreSQL<br>• MySQL<br>• MongoDB<br>• None                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| **ORM**                  | • Drizzle (TypeScript-first)<br>• Prisma (feature-rich)<br>• Mongoose (for MongoDB)<br>• None                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **Database Setup**       | • Turso (SQLite)<br>• Cloudflare D1 (SQLite)<br>• Neon (PostgreSQL)<br>• Supabase (PostgreSQL)<br>• Prisma Postgres<br>• PlanetScale<br>• MongoDB Atlas<br>• AWS Aurora (PostgreSQL/MySQL)<br>• Fly<br>• Railway<br>• Docker<br>• None (manual setup)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| **Authentication**       | • Better Auth<br>• Clerk<br>• Optional Cloudflare Turnstile or Google reCAPTCHA on Better Auth sign-in/sign-up<br>• Better Auth plugin addons: organizations (with per-organization Stripe plans), admin, two-factor, passkeys, magic links, email OTP, social login, email verification and password reset                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| **Payments**             | • Polar<br>• Stripe<br>• Autumn<br>• Dodo<br>• Creem<br>• Chargebee<br>• Commet<br>• None                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| **Email**                | • React Email rendering (`react-email`) with a `packages/email` workspace<br>• Cloudflare Email Sending or AWS SES sending via Alchemy<br>• None                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| **Internationalization** | • Lingui<br>• Paraglide<br>• i18next<br>• wuchale<br>• None<br>Cookie, prefix, or domain locale routing, plus an optional `i18n-translate` agent skill                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **Styling**              | Tailwind CSS with a shared shadcn/ui package for React web apps, with theme presets, component base (Base UI, Radix UI, React Aria), RTL, and pointer options                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **Deployment**           | • Web: Cloudflare, AWS, Vercel, Prisma, Hetzner, Docker<br>• Server: Cloudflare, AWS, Vercel, Prisma, Hetzner, Fly, Railway, Neon Functions, Docker                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **Addons**               | • PWA support<br>• Tauri (desktop applications)<br>• Electrobun (lightweight desktop shell)<br>• Starlight and Fumadocs (documentation sites)<br>• Biome, Oxlint, ESLint + Prettier, Ultracite, or Vite+ (linting and formatting)<br>• Lefthook, Husky (Git hooks) and commitlint (Conventional Commits)<br>• JS Boundaries, dependency-cruiser, Knip, anti-slop Oxlint rules, and Stylelint (architecture, import, unused-code, type-safety, and stylesheet checks)<br>• Bundle Analyzer (bundle reports and size budgets)<br>• Example feature (a Projects screen with permissions, seed data and tests to copy)<br>• Vitest (unit tests and coverage) and Playwright (end-to-end tests)<br>• GitHub Actions (a CI workflow with every check)<br>• evlog or Axiom (logging and observability)<br>• Sentry (error monitoring) and PostHog (product analytics)<br>• OneSignal (web and mobile push notifications)<br>• Mastra (AI agents) with an assistant-ui or CopilotKit chat UI<br>• Varlock or Env check (env validation, opt-in)<br>• MCP, Skills (agent tooling)<br>• OpenTUI, WXT (platform extensions)<br>• Turborepo, Nx, or Vite+ (monorepo orchestration) |
| **Provider Addons**      | • Cloudflare: Durable Objects, Containers, Sandboxes, R2, KV, Queues, Workers AI, AI Search, Flagship, Pipelines, Stream, RealtimeKit<br>• AWS: Lambda MicroVM, S3, Bedrock, SNS, SQS, Kinesis, EventBridge, Scheduler, CloudFront, ElastiCache<br>• Fly: Sprites, Redis, Tigris<br>• Railway: Redis, Buckets, Sandboxes<br>• Neon: AI Gateway, Buckets<br>• Prisma: Buckets                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| **Developer Experience** | • Automatic Git initialization<br>• Package manager choice (npm, pnpm, bun)<br>• Automatic dependency installation<br>• `generate resource` / `generate app` / `generate package` for existing projects<br>• Experimental portless dev mode                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

## Usage

```bash
Usage: create-better-t-stack [project-directory] [options]

Commands:
  create (default), create-json, generate, generate-json, add, add-json,
  schema, history, builder, docs, sponsors

Options:
  -V, --version                   Output the version number
  -y, --yes                       Use default configuration
  --template <type>               Use a template (mern, pern, t3, uniwind, none)
  --dry-run                       Validate configuration without writing files
  --frontend <types...>           Frontend types (tanstack-router, react-router, tanstack-start, next, nuxt, svelte, solid, astro, native-bare, native-uniwind, native-unistyles, none)
  --backend <framework>           Backend framework (hono, express, fastify, elysia, nitro, convex, self, none)
  --runtime <runtime>             Runtime (bun, node, workers, lambda, none)
  --api <type>                    API type (trpc, orpc, none)
  --database <type>               Database type (none, sqlite, postgres, mysql, mongodb)
  --orm <type>                    ORM type (none, drizzle, prisma, mongoose)
  --db-setup <setup>              Database setup (turso, neon, prisma-postgres, planetscale, mongodb-atlas, supabase, d1, docker, aurora, fly, railway, none)
  --db-setup-options <json>       Structured database setup options
  --manual-db                     Skip automatic database setup prompts
  --auth <provider>               Authentication (better-auth, clerk, none)
  --payments <provider>           Payments provider (polar, stripe, autumn, dodo, creem, chargebee, commet, none)
  --email-renderer <renderer>     Email renderer (react-email, none)
  --email-deploy <target>         Email deploy (cloudflare, ses, none)
  --i18n <library>                Internationalization library (lingui, paraglide, i18next, wuchale, none)
  --i18n-locales <locales>        Comma-separated locales; the first entry is the source locale unless --i18n-source-locale is given
  --i18n-source-locale <locale>   Canonical BCP-47 source locale; must be included in --i18n-locales (default en)
  --i18n-routing <strategy>       Locale routing strategy (cookie, prefix, domain)
  --i18n-domain <locale=host>     Locale-to-host mapping for domain routing; repeat once per locale
  --i18n-skill / --no-i18n-skill  Generate the i18n-translate agent skill (enabled by default)
  --shadcn-preset <preset>        shadcn theme preset code, named preset, or preset URL
  --shadcn-base <base>            shadcn component base (baseui, radixui, react-aria)
  --shadcn-rtl                    Enable right-to-left shadcn styles
  --shadcn-pointer                Enable shadcn pointer cursor styles
  --addons <types...>             Additional addons (see `create --help` for the full list, including provider addons)
  --web-deploy <setup>            Web deployment (cloudflare, prisma, aws, docker, vercel, hetzner, none)
  --server-deploy <setup>         Server deployment (cloudflare, prisma, aws, docker, vercel, hetzner, fly, railway, neon, none)
  --portless                      Experimental portless dev mode
  --git / --no-git                Initialize git repository
  --package-manager <pm>          Package manager (npm, pnpm, bun)
  --install / --no-install        Install dependencies
  --open <target>                 Open in an editor, IDE, or coding agent after creation
  --directory-conflict <strategy> Directory strategy (merge, overwrite, increment, error)
  --disable-analytics             Skip telemetry for this run
  -h, --help                      Display help
```

### Add to an Existing Project

`generate` adds resources, apps and packages to an existing Better-T-Stack monorepo. `generate app` requires a task runner (Turborepo, Nx, or Vite+).

```bash
# A complete feature: table, API, permissions, screens and tests (Next.js, oRPC, Drizzle, Postgres, organizations)
npx create-better-t-stack generate resource --name invoice --fields title:string amount:decimal dueDate:date:optional status:draft/sent/paid

# Another web app (for example an admin panel) next to apps/web, sharing the API, auth, and UI packages
npx create-better-t-stack generate app --kind frontend --name admin --frontend next

# Another backend or mobile app
npx create-better-t-stack generate app --kind backend --name worker --backend hono
npx create-better-t-stack generate app --kind mobile --name mobile --frontend native-uniwind

# A workspace package, optionally with Varlock env validation
npx create-better-t-stack generate package --name analytics --env-validation

# Addons on an existing project
npx create-better-t-stack add --addons pwa

# Template improvements since the project was created, merged with your changes through git
npx create-better-t-stack update --dry-run
npx create-better-t-stack update
```

A generated app is wired like the same app in a freshly created project: auth, API client, env and dependencies follow the project's stack, and it imports the shared workspace packages (`@<scope>/api`, `@<scope>/ui`, ...) instead of copies. Shared packages it needs but the project lacks (for example `packages/ui` when adding a React app to a Svelte project) are added too, and dependency versions follow the ones the project already pins.

Each web or backend app gets its own dev port, starting at 3002 and skipping ports other apps use. When the project has an API server, the new origin is added to `ADDITIONAL_CORS_ORIGINS` in `apps/server/.env`, which the server's CORS and Better Auth `trustedOrigins` read. With the varlock addon, the variable is also declared in `apps/server/.env.schema`. Set the same variable on your deployed server. The CLI prints manual steps when the server code doesn't match the generated templates, for example after you change it by hand.

The new app inherits the project's i18n library, auth, API client and addons. Addons tied to one web app (PWA, Tauri, Electrobun) stay on that app, and a backend or mobile app skips web-only addons such as Turnstile, Sentry and PostHog. OneSignal carries into web and mobile apps and is left out of backend apps. With evlog or Axiom, a new backend, or a Next.js, Nuxt, SvelteKit, TanStack Start or Astro app, gets its own logger under the service name `<project>-<app>`.

In projects deployed with Alchemy (`packages/infra`), an Astro app on Cloudflare is added to `alchemy.run.ts` for you, since Alchemy is what builds it: Alchemy dev runs it on its own port, and `alchemy deploy` deploys it. On a Cloudflare Workers server, set its deployed URL in the server's `CORS_ORIGIN` yourself.

#### Open gaps: `generate app` with Alchemy

`create` writes a complete `alchemy.run.ts` for every supported target. `generate app` edits the existing one only in the case above. Everything else needs a manual step, and the CLI says so when it applies:

- Every other web app (TanStack Router, React Router, TanStack Start, Next.js, Nuxt, SvelteKit, Solid), and an Astro app on Prisma or AWS, gets its own `dev` script and builds on its own, but isn't deployed until you add it to `alchemy.run.ts`.
- A Workers backend app isn't run or deployed until you add it to `alchemy.run.ts`. Other backend apps in an Alchemy project aren't added either, and the CLI does not mention it.
- On a Cloudflare Workers server, env comes from Worker bindings, so the new app's origin isn't added for you in dev or production: add it to the server's CORS and Better Auth `trustedOrigins` yourself. The deployed URL can't be filled in automatically, because the app already depends on the server's URL.

Combinations that `create` rejects are rejected here too, before any file is written (for example a Nuxt app in a tRPC project).

### Agent-Focused Commands

```bash
# Raw JSON payload input (agent-friendly)
create-better-t-stack create-json --json '{"projectName":"my-app","yes":true,"dryRun":true}'
create-better-t-stack add-json --json '{"projectDir":"./my-app","addons":["wxt"],"addonOptions":{"wxt":{"template":"react"}}}'
create-better-t-stack create-json --json '{"projectName":"db-app","database":"postgres","orm":"drizzle","dbSetup":"neon","dbSetupOptions":{"mode":"manual"}}'

# Runtime schema/introspection output
create-better-t-stack schema --name all
create-better-t-stack schema --name createInput
create-better-t-stack schema --name addInput
create-better-t-stack schema --name addonOptions
create-better-t-stack schema --name dbSetupOptions
create-better-t-stack schema --name cli

# Local stdio MCP server
npx create-better-t-stack@latest mcp
```

To install Better T Stack into supported agent configs with `add-mcp` and avoid relying on a global CLI install:

```bash
npx -y add-mcp@latest "npx -y create-better-t-stack@latest mcp"
```

When you scaffold with the `mcp` addon, Better T Stack itself can also be installed into supported agent configs through `add-mcp` using a package runner command instead of assuming a global CLI install. For Bun projects, the generated config uses the equivalent `bunx create-better-t-stack@latest mcp` server command inside `add-mcp`.

For MCP project creation, prefer `install: false`. Long dependency installs can exceed common MCP client request timeouts, so the safest flow is to scaffold first and run your package manager install command afterward in the project directory.

## Telemetry

This CLI collects anonymous usage data to help improve the tool. The data collected includes:

- Configuration options selected
- CLI version
- Node.js version
- Platform (OS)
- How the CLI was driven (prompts, flags, `--yes`, JSON, the programmatic API, or the MCP server)

Separately, one anonymous failure event is sent when a scaffold breaks (stage and error class, never full messages or paths). See the [analytics documentation](https://better-t-stack.dev/docs/analytics) for details.

**Telemetry is enabled by default in published versions** to help us understand usage patterns and improve the tool.

### Disabling Telemetry

You can disable telemetry by setting the `BTS_TELEMETRY_DISABLED` environment variable:

```bash
# Disable telemetry for a single run
BTS_TELEMETRY_DISABLED=1 npx create-better-t-stack

# Disable telemetry globally in your shell profile (.bashrc, .zshrc, etc.)
export BTS_TELEMETRY_DISABLED=1
```

The CLI also honors the cross-tool `DO_NOT_TRACK=1` convention (https://consoledonottrack.com), and `--disable-analytics` skips telemetry for a single run.

## Examples

Create a project with default configuration:

```bash
npx create-better-t-stack --yes
```

Validate a command without writing files:

```bash
npx create-better-t-stack --yes --dry-run
```

Create a project with specific options:

```bash
npx create-better-t-stack --database postgres --orm drizzle --auth better-auth --addons pwa biome
```

Create a project with Elysia backend and Node.js runtime:

```bash
npx create-better-t-stack --backend elysia --runtime node
```

Create a project with multiple frontend options (one web + one native):

```bash
npx create-better-t-stack --frontend tanstack-router native-bare
```

Create a project with Turso database setup:

```bash
npx create-better-t-stack --database sqlite --orm drizzle --db-setup turso
```

Create a project with Supabase PostgreSQL setup:

```bash
npx create-better-t-stack --database postgres --orm drizzle --db-setup supabase --auth better-auth
```

Create a project with Convex backend:

```bash
npx create-better-t-stack --backend convex --frontend tanstack-router
```

Create a project with documentation site:

```bash
npx create-better-t-stack --addons starlight
```

Create a minimal TypeScript project with no backend:

```bash
npx create-better-t-stack --backend none --frontend tanstack-router
```

Create a backend-only project with no frontend:

```bash
npx create-better-t-stack --frontend none --backend hono --database postgres --orm drizzle
```

Create a simple frontend-only project:

```bash
npx create-better-t-stack --backend none --frontend next --addons none
```

Create a Cloudflare Workers project:

```bash
npx create-better-t-stack --backend hono --runtime workers --database sqlite --orm drizzle --db-setup d1
```

Create a self-hosted fullstack project on Cloudflare with D1:

```bash
npx create-better-t-stack --backend self --frontend next --api trpc --database sqlite --orm drizzle --db-setup d1 --web-deploy cloudflare
```

Create a self-hosted project that ships as Docker containers (web + server + database via Docker Compose):

```bash
npx create-better-t-stack --frontend tanstack-router --backend hono --runtime bun --database postgres --orm drizzle --db-setup docker --web-deploy docker --server-deploy docker
```

Create a minimal API-only project:

```bash
npx create-better-t-stack --frontend none --backend hono --api trpc --database none --addons none
```

## Compatibility Notes

- **Convex backend**: Requires `database`, `orm`, `api`, `runtime`, and `server-deploy` to be `none`; auth can be `better-auth`, `clerk`, or `none` depending frontend compatibility
- **Backend 'none'**: If selected, this option will force related options like API, ORM, database, authentication, and runtime to 'none'.
- **Frontend 'none'**: Creates a backend-only project. When selected, PWA, Tauri, Electrobun may be disabled.
- **API 'none'**: Disables tRPC/oRPC setup. Can be used with backend frameworks for REST APIs or custom API implementations.
- **Database 'none'**: Disables database setup and requires ORM to be `none`.
- **ORM 'none'**: Can be used when you want to handle database operations manually or use a different ORM.
- **Runtime 'none'**: Only available with Convex backend, backend `none`, or backend `self`.
- **Cloudflare Workers runtime**: Only compatible with Hono backend. If a database is used, MongoDB is not supported.
- **Cloudflare D1 setup**: Requires `sqlite` and either `--runtime workers --server-deploy cloudflare` or `--backend self --web-deploy cloudflare`. For `backend self`, D1 is supported on `next`, `tanstack-start`, `nuxt`, `svelte`, `solid`, and `astro`.
- **Addons 'none'**: Skips all addons.
- **Nuxt, Svelte, Solid, and Astro** frontends are only compatible with the oRPC API layer
- **PWA support** requires TanStack Router, React Router, Next.js, or Solid
- **Tauri desktop app** requires TanStack Router, React Router, TanStack Start, Next.js, Nuxt, SvelteKit, or Astro
- **Electrobun desktop app** requires TanStack Router, React Router, TanStack Start, Next.js, Nuxt, SvelteKit, or Astro. Desktop packaging uses static web assets, so SSR-first frontends need a static/export build before desktop builds will work.
- **Cloudflare email deploy**: `--email-deploy cloudflare` requires a Cloudflare Workers deployment (`--server-deploy cloudflare`, or `--backend self` with `--web-deploy cloudflare`). `--email-deploy ses` uses the AWS SDK at runtime; email rendering and sending are independent, so either option works without the other.
- **Sentry and PostHog addons**: Require a web frontend and are creation-only. On `--web-deploy cloudflare`, Sentry runs inside the Worker through `@sentry/cloudflare` (except Astro, which is not supported there yet). Both stay disabled until their DSN or project token is set in the generated `.env` files.
- **OneSignal addon**: Requires a web or native frontend and is creation-only. It cannot be combined with `pwa`, because both register a service worker at the site root. Native push runs in a development build, not Expo Go. OneSignal stays disabled until its app ID is set in the generated `.env` files.
- **Mastra, assistant-ui, and CopilotKit addons**: Mastra runs on a Hono backend (Bun or Node.js runtime) or `--backend self` with Next.js. The chat UIs need a React web frontend (Next.js, TanStack Start, TanStack Router, or React Router) and a Hono backend on Bun or Node.js, or `--backend self` with Next.js or TanStack Start. `assistant-ui` and `copilotkit` cannot be combined. None of them support Cloudflare Workers deploys yet, and all are creation-only.
- **Better Auth plugin addons and reCAPTCHA**: `auth-organization`, `auth-admin`, `auth-two-factor`, `auth-passkey`, `auth-magic-link`, `auth-email-otp`, `auth-social`, `auth-emails`, and `recaptcha` require `--auth better-auth`, a React web frontend (Next.js, TanStack Router, TanStack Start, or React Router), and a backend other than Convex. The `auth-*` addons also need a database and an ORM. `turnstile` and `recaptcha` cannot be combined. All are creation-only.
- **User types and row-level security**: `--user-roles` needs `auth-admin` and must include `admin` plus at least one other type; profile tables need Drizzle. `--rls` needs Drizzle with Postgres, `auth-organization`, and an API (`trpc` or `orpc`).
- **Testing addons**: `vitest` cannot be combined with `vite-plus`, which already runs Vitest. `playwright` requires a web frontend.
- **Code quality addons**: `commitlint` and `strict-hooks` require `husky` or `lefthook`. `bundle-analyzer` requires a web frontend and does not support Astro on `--web-deploy cloudflare` or `prisma`. `env-check` is creation-only.
- **Turnstile addon**: Requires `better-auth` and Cloudflare deployment (`--web-deploy cloudflare`, plus `--server-deploy cloudflare` or `--backend self`). It is creation-only and cannot be added to an existing project. Set `TURNSTILE_DOMAINS` in `.env` to the production hostname(s) before deploying.

## Project Structure

The created project follows a clean monorepo structure:

```
my-better-t-app/
├── apps/
│   ├── web/          # Frontend application
│   ├── server/       # Backend API
│   ├── native/       # (optional) Mobile application
│   └── docs/         # (optional) Documentation site
├── packages/         # Shared packages
└── README.md         # Auto-generated project documentation
```

After project creation, you'll receive detailed instructions for next steps and additional setup requirements.
