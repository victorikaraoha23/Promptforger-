# PromptForge

PromptForge turns software ideas and existing project context into structured, ordered development plans and atomic coding prompts for AI coding tools such as Cursor, Claude Code, and GitHub Copilot.

## Product boundary

The initial product is a planning and workflow control layer for AI-assisted software development. It does not execute code in a user's repository or claim tests passed without evidence.

## Current build status

The repository now contains the initial Next.js application shell and a responsive, interactive workspace dashboard prototype. The dashboard currently uses illustrative local data; authentication, database persistence, AI analysis, source ingestion, and real project workflows are not implemented yet.

## Run locally

Requirements: Node.js 22 or newer and npm.

```bash
npm ci
npm run dev
```

Open http://localhost:3000.

Quality checks:

```bash
npm run lint
npm run typecheck
npm run build
# or
npm run check
```

## Initial stack

- Next.js App Router + React + TypeScript
- Tailwind CSS 4
- shadcn/ui-compatible component configuration and Radix UI primitives
- Lucide icons
- ESLint

Supabase, AI orchestration, storage, billing, and production hosting are planned but not connected. Vercel is the leading hosting option because this is a Next.js application, but the deployment target has not been configured or selected.

## Documentation

- [Product requirements](docs/PRD.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Design system](docs/DESIGN_SYSTEM.md)
- [Development plan](docs/DEVELOPMENT_PLAN.md)
- [Master build prompt](docs/MASTER_BUILD_PROMPT.md)
- [Security](docs/SECURITY.md)
- [Testing strategy](docs/TESTING_STRATEGY.md)

## Engineering workflow

Read [AGENTS.md](AGENTS.md) before making changes. Work in small, reviewable phases. Do not mark a phase complete without satisfying its acceptance criteria and reporting actual verification evidence.
