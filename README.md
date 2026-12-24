# PromptForge

PromptForge turns software ideas and existing project context into structured, ordered development plans and atomic coding prompts for AI coding tools such as Cursor, Claude Code, and GitHub Copilot.

## Product boundary

The initial product is a planning and workflow control layer for AI-assisted software development. It does not execute code in a user's repository or claim tests passed without evidence.

## Current build status

The MVP now includes Supabase authentication, persistent project and requirements records, private source uploads, AI-assisted discovery, architecture proposals, dependency-aware implementation roadmaps, task tracking, prompt handoff, and project activity history. AI-generated artifacts are saved for review; users approve planning stages before the next stage unlocks.

## Run locally

Requirements: Node.js 22 or newer and npm.

```bash
npm ci
npm run dev
```

Copy `.env.example` to `.env.local` and supply the PromptForge Supabase URL and publishable key. Add an `AI_GATEWAY_API_KEY` for local AI planning. `AI_GATEWAY_MODEL` defaults to `google/gemini-2.5-flash-lite`; choose another current `provider/model` ID from the Vercel AI Gateway model catalogue if required. Vercel deployments use AI Gateway OIDC when enabled for the project. Then open http://localhost:3000.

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
- ESLint\n- Vercel AI Gateway + AI SDK structured generation\n- Playwright Chromium end-to-end tests

### Supabase resources

- `projects`: user-owned project workspaces.
- `requirements`: project-scoped requirements with priority, review state, and acceptance criteria.
- `project_files`: metadata for uploaded project context files.
- `project-assets`: private Storage bucket; files are stored under `<user-id>/<project-id>/...`, with a 25 MB per-file limit.
- Row Level Security is enabled on all application tables and Storage object policies restrict access to the signed-in user's folder.

Database migrations live in `supabase/migrations/`. Apply pending migrations to the linked Supabase project before deploying the matching application version. Supported source inputs include PDF, DOCX, plain text, Markdown, JSON, YAML, common source-code text files, and PNG/JPEG/WebP images. Public GitHub repository README files can be read; private GitHub repository access is not part of this MVP. Per-file upload size is limited to 25 MB, with a 60 MB total source-processing cap per generation request and 5 MB per image included in AI analysis. AI planning is limited to 20 successful generations per user per rolling 24-hour period. The Vercel project has `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and `AI_GATEWAY_MODEL` configured for production, preview, and development. Vercel-hosted AI requests use OIDC; local development requires `AI_GATEWAY_API_KEY`. Common token, private-key, and credential patterns are redacted from extracted text before model submission. Image contents are not redacted, so never upload credentials, private keys, or customer data.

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
