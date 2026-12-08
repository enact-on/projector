# Better-T-Stack

A modern CLI tool for scaffolding end-to-end type-safe TypeScript projects with best practices and customizable configurations

<br />

<a href="https://vercel.com/oss">
  <img alt="Vercel OSS Program" src="https://vercel.com/oss/program-badge.svg" />
</a>

## Sponsors

<p align="center">
<img src="https://sponsors.better-t-stack.dev/sponsors.png" alt="Sponsors">
</p>

https://github.com/user-attachments/assets/87b541ea-9d4d-4734-b383-00784b0b43ff

## Philosophy

- Roll your own stack: you pick only the parts you need, nothing extra.
- Minimal templates: bare-bones scaffolds with zero bloat.
- Latest dependencies: always use current, stable versions by default.
- Free and open source: forever.

## Quick Start

```bash
# Using bun (recommended)
bun create better-t-stack@latest

# Using pnpm
pnpm create better-t-stack@latest

# Using npm
npx create-better-t-stack@latest
```

Add to an existing project:

```bash
# Another web app sharing the project's API, auth, and UI packages (requires Turborepo, Nx, or Vite+)
npx create-better-t-stack@latest generate app --kind frontend --name admin --frontend next

# A new workspace package
npx create-better-t-stack@latest generate package --name analytics --env-validation
```

## Claude Code plugin

Want your AI assistant to scaffold and extend projects with Better-T-Stack? Install the plugin and it will plan a valid stack and generate it through the bundled MCP server instead of hand-rolling boilerplate.

```bash
/plugin marketplace add AmanVarshney01/create-better-t-stack
/plugin install better-t-stack@better-t-stack
```

Then ask: _"create a fullstack app with Next, Hono, Postgres and Better Auth"_, or run `/better-t-stack:new <description>`. See [`plugin/`](plugin) and the [Agent Workflows docs](https://better-t-stack.dev/docs/cli/agent-workflows#claude-code-plugin).

## Features

- Frontend: React (TanStack Router, React Router, TanStack Start), Next.js, Nuxt, Svelte, Solid, Astro, React Native (Bare, Uniwind, Unistyles), or none
- Backend: Hono, Express, Fastify, Elysia, Nitro, Self (fullstack web app), Convex, or none
- API: tRPC or oRPC (or none)
- Runtime: Bun, Node.js, Cloudflare Workers, or AWS Lambda (AWS server compute: Fargate, Lambda, EC2, EKS)
- Databases: SQLite, PostgreSQL, MySQL, MongoDB (or none)
- ORMs: Drizzle, Prisma, Mongoose (or none)
- Auth: Better Auth or Clerk (optional), with optional Cloudflare Turnstile on Better Auth forms
- Payments: Polar, Stripe, Autumn, Dodo, Creem, Chargebee, Commet (optional)
- Email: React Email rendering, sent through Cloudflare Email Sending or AWS SES (optional)
- i18n: Lingui, Paraglide, i18next, or wuchale, with cookie, prefix, or domain locale routing (optional)
- UI: shadcn/ui with theme presets, component base (Base UI, Radix UI, React Aria), RTL, and pointer options
- Addons: Turborepo, Nx, Vite+, PWA, Tauri, Electrobun, Biome, Oxlint, ESLint + Prettier, Ultracite, Lefthook, Husky, commitlint, JS Boundaries, dependency-cruiser, Knip, Bundle Analyzer, Vitest, Playwright, Starlight, Fumadocs, MCP, OpenTUI, WXT, Skills, evlog, Axiom, Sentry, PostHog, OneSignal, Mastra, assistant-ui, CopilotKit, Turnstile, reCAPTCHA, Better Auth plugins (organizations, admin, two-factor, passkeys, magic links, email OTP, social login, auth emails), Varlock and Env check (opt-in)
- Provider addons: Cloudflare (Durable Objects, Containers, Sandboxes, R2, KV, Queues, Workers AI, AI Search, Flagship, Pipelines, Stream, RealtimeKit), AWS (Lambda MicroVM, S3, Bedrock, SNS, SQS, Kinesis, EventBridge, Scheduler, CloudFront, ElastiCache), Fly, Railway, Neon (AI Gateway, Buckets), Prisma Buckets
- Examples: Todo, AI
- DB Setup: Turso, Neon, Supabase, Prisma Postgres, PlanetScale, MongoDB Atlas, Cloudflare D1, AWS Aurora, Fly, Railway, Docker
- Web Deploy: Cloudflare, AWS, Vercel, Prisma, Hetzner, Docker
- Server Deploy: Cloudflare, AWS, Vercel, Prisma, Hetzner, Fly, Railway, Neon Functions, Docker
- Generators: add workspace packages and extra frontend, backend, or mobile apps to an existing project with `generate package` / `generate app`
- Experimental portless dev mode (`--portless`)

Type safety end-to-end, clean monorepo layout, and zero lock-in: you choose only what you need.

## Repository Structure

This repository is organized as a monorepo containing:

- **CLI**: [`apps/cli`](apps/cli) - The scaffolding CLI tool
- **Documentation**: [`apps/web`](apps/web) - Official website and documentation
- **Plugin**: [`plugin`](plugin) - Claude Code plugin (MCP server + skills + commands + agent)

## Documentation

Visit [better-t-stack.dev](https://better-t-stack.dev) for full documentation, guides, and examples. You can also use the visual Stack Builder at `https://better-t-stack.dev/new` to generate a command for your stack.

## Development

```bash
# Clone the repository
git clone https://github.com/AmanVarshney01/create-better-t-stack.git

# Install dependencies
bun install

# Start CLI development
bun dev:cli

# Start website development
bun dev:web
```

## Want to contribute?

Please read the Contribution Guide first and open an issue before starting new features to ensure alignment with project goals.

- Docs: [`./apps/web/content/docs/contributing.mdx`](./apps/web/content/docs/contributing.mdx)
- Repo guide: [`./.github/CONTRIBUTING.md`](./.github/CONTRIBUTING.md)

## Star History

<a href="https://www.star-history.com/#AmanVarshney01/create-better-t-stack&Date">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=AmanVarshney01/create-better-t-stack&type=Date&theme=dark" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=AmanVarshney01/create-better-t-stack&type=Date" />
   <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=AmanVarshney01/create-better-t-stack&type=Date" />
 </picture>
</a>
