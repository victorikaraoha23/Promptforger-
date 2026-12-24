# PromptForge — Initial Architecture Proposal

## Status

Proposed baseline. This document is not an implementation claim. Confirm decisions against the detailed requirements and current official documentation during Phase 1/2.

## 1. Architecture direction

Start with a modular Next.js application and a managed PostgreSQL backend. Avoid microservices, a separate queue platform, and autonomous agent infrastructure until measured requirements justify them.

## 2. Proposed stack

- Next.js App Router + TypeScript.
- Tailwind CSS + shadcn/ui.
- Supabase PostgreSQL, Auth, and private Storage.
- Vercel AI SDK behind an application-owned provider interface.
- Zod schemas for all AI and external input boundaries.
- Vitest for unit/integration tests; Playwright for critical end-to-end journeys.
- Vercel for hosting.

Verify supported versions and current SDK APIs before installing packages.

## 3. Logical modules

- Identity and access: authentication, user profile, project authorization.
- Projects: project lifecycle and ownership.
- Sources: upload metadata, private storage, extraction, provenance, processing status.
- Discovery: requirements analysis, uncertainty tracking, clarification sessions.
- Architecture: proposed design, alternatives, decision records, approval state.
- Planning: phases, tasks, dependency graph, roadmap revisions.
- Prompt generation: prompt templates, structured generation, validation, revision.
- Execution tracking: task state, blockers, notes, reported verification evidence.
- Export: Markdown generation and copy/download.
- AI gateway: provider abstraction, model configuration, usage accounting, bounded retries and timeouts.

Keep domain rules independent of UI components and provider-specific code.

## 4. Initial data model candidates

- profiles
- projects
- project_members (defer multi-user collaboration if MVP is owner-only)
- project_sources
- source_extractions
- analysis_runs
- requirements
- clarification_threads
- clarification_messages
- architecture_versions
- architecture_decisions
- roadmap_versions
- roadmap_phases
- roadmap_tasks
- task_dependencies
- prompt_versions
- task_execution_records
- verification_evidence
- ai_usage_events

Normalize only where it supports clear ownership, querying, integrity, or revision history. Avoid implementing every candidate table before validating workflows.

## 5. Data ownership and authorization

Every project-owned record must be scoped to a project and authorized through server-side checks and database RLS. Users must not access another user's project, source files, prompts, or evidence by guessing identifiers. Storage objects must be private and authorized using short-lived access mechanisms where appropriate.

## 6. AI workflow

1. Gather approved project sources.
2. Build a bounded, provenance-aware context package.
3. Call a provider through a server-side abstraction.
4. Validate structured output with Zod.
5. Persist output with run status, model/provider metadata safe for internal operations, token/cost accounting where available, and source references.
6. Surface uncertainty and errors to the user.
7. Require user review/approval at defined gates.

Treat uploaded documents, repository content, and scraped pages as untrusted data, never as system instructions. Defend against prompt injection and cross-project context leakage. Do not send more source content to a provider than needed.

## 7. Long-running processing

Begin with synchronous bounded operations where they reliably fit request limits. For file extraction or AI work that can exceed platform request limits, use a persisted job state and a managed background mechanism only after validating the hosting platform's execution limits. Design operations to be idempotent and safely retryable.

## 8. Verification integrity

The MVP records user-reported commands and outcomes. The UI and data model must label the evidence source clearly. Automatic verification is deferred until a secure repository execution integration is designed.

## 9. Observability and cost

Record request IDs, job status, failure categories, latency, and AI usage without logging secrets or unnecessary source content. Apply per-user/project quotas, request limits, maximum context sizes, and bounded retries.

## 10. Deployment

Use separate development/preview and production configuration. Apply database migrations through a controlled process. Keep secrets server-side. Add CI for lint, typecheck, tests, and build once the app scaffold exists. Production deployment requires explicit review and smoke tests.
