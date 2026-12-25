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
- [x] Add deterministic completeness, scope, dependency, contradiction, and schema checks.
- [x] Add representative AI evaluation fixtures for good and deliberately defective roadmaps.
- [x] Persist the advisory quality report with the roadmap and surface warnings in Planning before prompts are copied.
- [ ] Expand the fixture corpus using anonymized real model outputs and track false-positive rates.
**Gate:** quality checks catch known malformed and incomplete prompts without silently rewriting model output.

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

The MVP implementation is now integrated into main. The application has a working Next.js/Supabase foundation, authenticated project workspaces, project lifecycle controls, private source uploads and extraction, public GitHub README context, structured AI discovery and architecture generation, approval gates, dependency-aware roadmap generation, task progress tracking, individual coding-prompt copy, and project activity history.

The Prompt Studio exports the complete implementation plan as a portable Markdown document, including discovery context, architecture decisions, phases, task dependencies, acceptance criteria, verification instructions, and individual coding prompts. Roadmap task prompts are also wrapped in a deterministic execution contract containing project context, approved technical direction, prerequisites, scope boundaries, acceptance criteria, verification instructions, and stop/report conditions. Both workflows have deterministic unit coverage. Prompt Studio can also copy a redacted project handoff summary with current progress, eligible next tasks, blockers, active notes/evidence, and recent activity.

Verified locally on the current build branch:
- npm run check — lint, TypeScript, nine unit tests, and production build pass.
- npm run test:e2e — all twelve Chromium smoke/security tests pass, including unauthenticated source, requirement, and roadmap-reset routes.

Remaining work is not another scaffold. Priorities are:
1. Add authenticated end-to-end coverage for the real create → ingest → discovery → approval → architecture → roadmap → task → export → reset/rebuild journey. This still needs a dedicated test principal; credentials are intentionally not embedded in CI.
2. Add representative AI evaluation fixtures and contradiction/scope-drift checks on top of the deterministic task-prompt contract.
3. Complete production deployment verification against the final main commit and document operational recovery.
4. Evaluate billing only after usage and retention data justify a paid plan.

The current Playwright suite covers unauthenticated smoke/security behavior, including the roadmap reset endpoint; it does not yet prove the full authenticated planning workflow. AI calls still require a correctly configured AI Gateway environment and are not exercised by the browser smoke suite.

Backend reliability is implemented for planning generation and project input mutation. Planning generation commits the analysis, roadmap tasks, dependency edges, project phase, and activity event through one SECURITY INVOKER Postgres function. A failure rolls the entire commit back. The database rechecks ownership, active operation lock, approval/version gates, duplicate task keys, invalid dependencies, and dependency cycles. Project inputs and planning artifacts are revisioned, stale approvals are blocked, and roadmap reset preserves the prior task history transactionally.


### Backend mutation and context integrity (integrated in main)

Source uploads/removals and requirement create/update/delete now use authenticated API routes. Database triggers reject conflicting concurrent operations even if a client attempts direct table writes, and commit activity plus context-version increments atomically with each input mutation. The guards temporarily tolerate legacy direct writes when no conflicting operation is active so the currently deployed client remains functional during rollout; the new API routes always acquire explicit locks. Project name/description/source changes also advance the context version. Analyses and tasks store the context version they were generated from; stale analyses cannot be edited or approved, and stale tasks cannot be changed. Extracted source text is treated as a derived cache: refreshing it requires the active workflow lock and advances the context version only when the extracted text changes. The context revision counter itself cannot be changed directly by clients.

Project inputs are locked once roadmap tasks exist until the user explicitly resets the roadmap. Reset is a single database transaction: it snapshots the prior roadmap analysis, task rows, dependency edges, coding prompts, statuses, notes and evidence; clears only active task rows; increments the project context version; resets progress; and records an activity event. Archived roadmap snapshots are immutable to the Data API and visible in the Planning screen. The user can then revise sources and requirements and regenerate discovery, architecture and the roadmap without losing the previous implementation record.
