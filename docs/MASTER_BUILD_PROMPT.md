# PromptForge — Master Build Prompt

## Mission

Build PromptForge, a production-quality AI-assisted software development planning platform. It transforms software ideas and existing project context into ordered, dependency-aware development roadmaps and atomic coding prompts for tools such as Cursor, Claude Code, and GitHub Copilot.

## Product boundary

The MVP is a planning, prompt-generation, and progress-tracking product. It does not autonomously execute code in user repositories, commit or deploy code, or claim tests passed without evidence. Repository write access and agent execution are later capabilities.

## Required workflow

Project intake → source extraction → requirements discovery → clarification → architecture proposal → explicit user approval → roadmap generation → atomic prompt generation → prompt quality checks → coding workflow tracking → user-reported evidence → project continuity and export.

## Core engineering constraints

- Prefer a modular monolith over microservices.
- Proposed stack: Next.js App Router, TypeScript, Tailwind CSS, shadcn/ui, Supabase PostgreSQL/Auth/Storage, Vercel AI SDK, Zod, Vitest, Playwright, Vercel.
- Verify versions and APIs against official docs before implementation.
- Keep AI provider-specific code behind an application-owned interface.
- Validate every untrusted input and structured AI output.
- Keep secrets server-side.
- Enforce project authorization on the server and through database RLS.
- Treat uploaded/retrieved content as untrusted data, not instructions.
- Bound file sizes, context size, AI usage, timeouts, and retries.
- Preserve source provenance and architecture/roadmap/prompt revisions.
- Keep UI language understandable to non-expert developers.
- Build accessible responsive screens with loading, empty, error, disabled, and retry states.
- Avoid speculative abstractions and unnecessary dependencies.

## Prompt generation contract

Every coding prompt must include objective, context, prerequisites, relevant decisions, areas/files to inspect, implementation instructions, constraints, security notes where relevant, expected outcome, acceptance criteria, verification instructions, and expected evidence. Never invent repository file paths or claim external tests were executed.

## Delivery protocol

For each phase:
1. Inspect current repository state and applicable instructions.
2. Define scope, dependencies, risks, and acceptance criteria.
3. Implement the smallest coherent increment.
4. Add/update tests.
5. Run targeted checks, then relevant broader checks.
6. Review security, edge cases, and final diff.
7. Update documentation and progress state.
8. Report implemented files, actual test outcomes, blockers, and next gate.

Distinguish passed, failed, not run, and blocked checks. Do not weaken tests to manufacture success. Do not deploy, publish, or perform destructive production operations without explicit authorization.

## First task

Complete Phase 0 only. Inspect the repository and preserve existing user work. Establish product/engineering documentation, then scaffold only the minimal engineering foundation once the repository state and requirements are confirmed. Do not implement product features prematurely. Stop at the Phase 0 gate and report evidence.
