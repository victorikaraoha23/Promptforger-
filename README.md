# PromptForge

PromptForge turns software ideas and existing project context into structured, ordered development plans and atomic coding prompts for AI coding tools such as Cursor, Claude Code, and GitHub Copilot.

## Product boundary

The initial product is a planning and workflow control layer for AI-assisted software development. It does not execute code in a user's repository or claim tests passed without evidence.

## Current build status

The application now has Supabase email/password authentication, a protected workspace route, persistent project and requirements records, and private project-file uploads. Architecture planning, task tracking, AI analysis, and prompt generation are still future build slices; do not treat their current presentation as working functionality.

## Run locally

Requirements: Node.js 22 or newer and npm.

```bash
npm ci
npm run dev
```

Copy `.env.example` to `.env.local` and supply the PromptForge Supabase URL and publishable key. Then open http://localhost:3000.

In Supabase Dashboard → Authentication → URL Configuration, set the Site URL to `https://promptforger-alpha.vercel.app` and add these redirect URLs:

- `https://promptforger-alpha.vercel.app/auth/callback`
- `http://localhost:3000/auth/callback`

Email/password sign-up uses email confirmation when confirmation is enabled in Supabase Auth.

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
- Supabase Auth + Postgres + private Storage
- ESLint

### Supabase resources

- `projects`: user-owned project workspaces.
- `requirements`: project-scoped requirements with priority, review state, and acceptance criteria.
- `project_files`: metadata for uploaded project context files.
- `project-assets`: private Storage bucket; files are stored under `<user-id>/<project-id>/...`, with a 25 MB per-file limit.
- Row Level Security is enabled on all application tables and Storage object policies restrict access to the signed-in user's folder.

Database migrations live in `supabase/migrations/`. The Vercel project has `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` configured for production, preview, and development.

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
