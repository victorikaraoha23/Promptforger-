# PromptForge — Development Plan

## Delivery rule

Complete one phase at a time. Each phase has a written scope, acceptance criteria, test evidence, and review gate. Do not claim completion because code compiles alone.

## Phase 0 — Repository and engineering foundation
- [x] Identify existing PromptForge repository.
- [x] Inspect root contents and existing AGENTS.md.
- [x] Add canonical product and engineering documentation.
- [ ] Confirm default branch and repository settings.
- [ ] Establish CI and complete application scaffold verification.
**Gate:** repository instructions and product docs are consistent; app scaffold builds and baseline CI passes.

## Phase 1 — Product specification and UX
- [x] Finalize MVP requirements and open decisions.
- [x] Define sitemap, user journeys, screen states, responsive behavior, and design system.
- [x] Produce detailed frontend implementation specifications.
- [x] Establish dashboard preview and responsive workspace shell.
- [x] Add a three-step project intake prototype for ideas, pasted specifications, GitHub URLs, and local file selection.
- [x] Add an editorial public landing page that explains the planning workflow, deliverables, execution boundary, and intended audience.
- [x] Preserve the workspace preview at `/app`, separate from the public landing page.
- [ ] Review landing page, onboarding, and remaining core screen specifications.
**Gate:** every MVP journey and screen state is specified and reviewed.

## Phase 2 — Application foundation
- Scaffold Next.js/TypeScript application.
- Configure linting, formatting, type checking, and tests.
- Configure Supabase environments, auth, migrations, and RLS.
- Implement protected application shell and project CRUD.
**Gate:** authenticated users can securely create and manage isolated projects.

## Phase 3 — Project intake
- Implement text input and multi-file upload.
- Add private storage, validation, extraction, provenance, status, retry, and deletion.
- Add supported format fixtures and failure tests.
**Gate:** supported sources are extracted and associated with the correct project; invalid and failed sources are reported accurately.

## Phase 4 — AI requirements discovery
- Build structured analysis schemas and provider abstraction.
- Extract requirements and uncertainty.
- Implement clarification workflow and editable specification.
**Gate:** analysis is schema-valid, traceable to sources, and user-reviewable.

## Phase 5 — Architecture planning
- Generate architecture options, rationale, trade-offs, risks, and diagrams.
- Implement editing, versioning, and explicit approval.
**Gate:** roadmap generation is blocked until architecture approval.

## Phase 6 — Roadmap generation
- Generate phases, atomic tasks, dependencies, and parallelizable work.
- Validate dependency graph for missing references and cycles.
- Implement review and editing.
**Gate:** approved roadmap has valid dependencies and a clear task order.

## Phase 7 — Atomic prompt generation
- Generate detailed prompts from task + approved architecture + project context.
- Include constraints, acceptance criteria, verification, and stop conditions.
- Version prompts and support regeneration.
**Gate:** prompts are individually actionable and consistent with approved decisions.

## Phase 8 — Prompt quality assurance
- Add deterministic completeness, scope, dependency, contradiction, and schema checks.
- Add representative AI evaluation fixtures.
**Gate:** quality checks catch known malformed and incomplete prompts.

## Phase 9 — Coding workspace and progress
- Implement task board, prompt viewer, copy/export, statuses, blockers, notes, and evidence.
- Enforce prerequisite eligibility.
**Gate:** users can track the full plan without losing evidence or context.

## Phase 10 — Coding-tool compatibility
- Add tool-neutral Markdown export and optional formatting presets.
- Test copy/paste usability in representative coding tools.
**Gate:** exports preserve context and are usable without proprietary integrations.

## Phase 11 — Continuity
- Add project activity, decision history, affected-task detection, context summaries, and resume flow.
**Gate:** project changes are surfaced and stale prompts are not silently treated as current.

## Phase 12 — Billing
- Select payment provider after market and regional availability review.
- Implement entitlements, quotas, usage accounting, subscription lifecycle, and webhooks.
**Gate:** entitlements are enforced server-side and billing events are idempotent.

## Phase 13 — Security and reliability
- Review RLS, storage authorization, input boundaries, rate limits, prompt injection, secrets, and data deletion.
**Gate:** security and isolation tests pass; high-severity findings are resolved.

## Phase 14 — Full product testing
- Unit, integration, end-to-end, ingestion, AI evaluation, isolation, billing, responsive, and recovery tests.
**Gate:** critical journeys pass and remaining defects are explicitly triaged.

## Phase 15 — Production deployment
- Configure domain, production secrets, migrations, monitoring, backups, rollback, and smoke tests.
**Gate:** live signup-to-plan-export journey verified in production.

## Phase 16 — Post-launch expansion
- Evaluate GitHub read integration, automatic evidence, agent integrations, execution coordination, and collaboration using real user demand.

## Current status

The repository foundation, editorial public landing page, and initial dashboard preview are in place. The project intake UI now supports selecting a source type, entering project details, choosing local files in the browser, reviewing the intake, and creating a local in-memory preview project. This is not a backend upload or AI analysis workflow: selected files are not transmitted or persisted, GitHub repositories are not fetched, and project state is lost on refresh. Phase 1 still requires review of the public landing page and remaining MVP screens. No application feature should be reported as production-ready until code and tests prove it.
