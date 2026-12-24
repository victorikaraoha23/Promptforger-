# PromptForge

PromptForge turns software ideas and existing project context into structured, ordered development plans and atomic coding prompts for AI coding tools.

## Product boundary

The initial product is a planning and workflow control layer for AI-assisted software development. It does not execute code in a user's repository or claim tests passed without evidence.

## Core workflow

1. Submit an idea, repository overview, README, specification, or source documents.
2. Analyze requirements and identify missing decisions.
3. Clarify requirements with the user.
4. Recommend architecture and technology choices.
5. Obtain explicit architecture approval.
6. Generate a dependency-aware development roadmap.
7. Generate atomic coding prompts with acceptance criteria and verification instructions.
8. Track implementation status, blockers, and user-provided test evidence.
9. Resume work with preserved project context.

## Repository status

This repository currently contains engineering-agent guidance and the initial product documentation. Application code has not yet been scaffolded.

## Planned stack

- Next.js and TypeScript
- Tailwind CSS and shadcn/ui
- Supabase PostgreSQL, Auth, and private Storage
- Vercel AI SDK behind a provider abstraction
- Zod for validation
- Vitest and Playwright
- Vercel deployment

These are proposed choices pending the architecture phase; verify current versions and integration details before implementation.

## Documentation

- [Product requirements](docs/PRD.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Development plan](docs/DEVELOPMENT_PLAN.md)
- [Master build prompt](docs/MASTER_BUILD_PROMPT.md)
- [Security](docs/SECURITY.md)
- [Testing strategy](docs/TESTING_STRATEGY.md)

## Engineering workflow

Read [AGENTS.md](AGENTS.md) before making changes. Work in small, reviewable phases. Do not mark a phase complete without satisfying its acceptance criteria and reporting actual verification evidence.
