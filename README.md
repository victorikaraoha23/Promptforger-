# PromptForge

PromptForge turns software ideas and existing project context into structured, ordered development plans and atomic coding prompts for AI coding tools such as Cursor, Claude Code, and GitHub Copilot.

## Product boundary

PromptForge is a planning and workflow control layer for AI-assisted software development. It does not execute code in a user's repository or claim tests passed without user-provided evidence.

## MVP capabilities

- Email/password authentication and private, user-owned workspaces.
- Project creation, editing, archiving, restoration, and permanent deletion.
- Private source uploads and removal, with PDF, DOCX, Markdown, text, JSON, YAML, source-code text, and PNG/JPEG/WebP support.
- Public GitHub README import. Private GitHub repository access is not included.
- AI discovery briefs with users, workflows, suggested requirements, assumptions, risks, and clarification questions.
- Versioned architecture proposals covering stack, components, data, integrations, security, and trade-offs.
- Dependency-aware implementation roadmaps, atomic tasks, acceptance criteria, verification instructions, copyable coding prompts, and a complete Markdown build-plan export.
- Task status, blockers, notes, user-reported verification evidence, calculated progress, project activity history, and a copyable project handoff summary.
- Explicit approval gates. Architecture is tied to the discovery version it was generated from; planning versions lock after roadmap tasks exist so task history stays consistent.

AI outputs are drafts until reviewed and approved. PromptForge never represents an AI-generated plan as completed implementation.

## Run locally

Requirements: Node.js 22.6 or newer and npm.

```bash
npm ci
npm run dev
```

Copy `.env.example` to `.env.local` and provide:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
- `AI_GATEWAY_API_KEY` for local AI generation
- Optional `AI_GATEWAY_MODEL` (defaults to `google/gemini-2.5-flash-lite`)

Vercel-hosted AI requests use Vercel OIDC with AI Gateway; local development uses the API key. Open http://localhost:3000.

### Supabase Auth redirects

In Supabase Dashboard → Authentication → URL Configuration, set the Site URL to:

`https://promptforger-victorikaraoha23-9911s-projects.vercel.app`

Add these redirect URLs (and replace the host if a custom domain is connected):

- `https://promptforger-victorikaraoha23-9911s-projects.vercel.app/auth/callback`
- `https://promptforger-git-main-victorikaraoha23-9911s-projects.vercel.app/auth/callback`
- `https://*-victorikaraoha23-9911s-projects.vercel.app/auth/callback`
- `http://localhost:3000/auth/callback`

Email/password sign-up uses email confirmation when confirmation is enabled in Supabase Auth.

## Data and security

Supabase migrations live in `supabase/migrations/`. Apply pending migrations to the linked project before deploying the matching application version.

Application tables:

- `projects`: user-owned project workspaces.
- `requirements`: project-scoped requirements with category, priority, review state, and acceptance criteria.
- `project_files`: private source-file metadata, extracted text, and processing state.
- `project_analyses`: versioned discovery, architecture, and roadmap outputs, approval state, model, token usage, upstream source version, and the project context version used to generate each artifact.
- `project_tasks`: implementation tasks, prompts, acceptance criteria, verification instructions, blockers, notes, evidence, and their source context version.
- `project_task_dependencies`: task prerequisites.
- `project_activity`: project event history.
- `project_generation_locks`: short-lived per-project operation locks shared by generation, approvals, uploads, and project lifecycle operations.
- `generation_usage_reservations`: user-level rolling 24-hour generation reservations that survive project deletion.
- `project-assets`: private Storage bucket; objects are stored under `<user-id>/<project-id>/...`.

Row Level Security is enabled on all application tables and Storage policies scope objects to the signed-in user's folder. Server routes verify the authenticated user and project ownership. Workflow RPCs use SECURITY INVOKER and rely on ownership-scoped RLS policies. Task status transitions execute atomically under a project-row lock. Planning generation commits its analysis, roadmap tasks, dependency edges, project phase, and activity event in a single Postgres transaction; a failed commit leaves no partial planning records. The database revalidates ownership, active operation locks, approval/version gates, and roadmap dependency integrity. Source and requirement mutations update the project context version with an activity event in the same transaction. New API routes acquire explicit operation locks; database guards reject conflicting concurrent operations while preserving compatibility with the currently deployed browser client during rollout. Analyses and tasks record the context version they were generated from; stale artifacts cannot be approved or updated. Source/requirement inputs and project identity details are locked after roadmap generation until a safe roadmap-reset workflow exists.

Upload limits: 25 MB per file, 60 MB total source-processing per generation request, and 5 MB per image sent for AI analysis. AI planning is limited to 20 reserved generation attempts per user per rolling 24-hour period. Reservations are atomic and are not reset by deleting a project. Common private-key, token, and credential patterns are redacted across the complete text prompt—including project briefs, extracted sources, requirements, and clarification answers—before model submission. Image contents are not redacted; do not upload credentials, private keys, or customer data. Source text and images are sent to the configured AI Gateway model when you request generation.

Vercel production, preview, and development environments have `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and `AI_GATEWAY_MODEL` configured. The default model is the low-cost `google/gemini-2.5-flash-lite`.

## Quality checks

```bash
npm run lint
npm run typecheck
npm run test:unit
npm run build
npm run test:e2e
# or run the local quality gate
npm run check
```

GitHub Actions runs lint, type-check, production build, and Playwright Chromium smoke/security tests on pull requests and pushes to `main`. Playwright reports, traces, and failure screenshots are uploaded as workflow artifacts.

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
