# PromptForge — Testing Strategy

## Principles
- Test user-visible behavior and domain invariants, not implementation details alone.
- Add regression tests for defects.
- Keep tests deterministic and use non-sensitive fixtures.
- Report checks as passed, failed, not run, or blocked.
- A green suite is evidence, not proof of zero defects.

## Test layers
- Unit: dependency graph validation, task eligibility, prompt completeness, schema parsing, usage calculations.
- Integration: database authorization, storage access, source processing, AI provider adapter, persistence and retry behavior.
- End-to-end: signup/login, create project, ingest sources, clarify requirements, approve architecture, generate roadmap/prompts, export, update task evidence, resume project.
- Security: cross-user project access, private file access, prompt injection handling, invalid uploads, rate limits, and secret leakage.
- AI evaluations: missing requirements, contradictory inputs, unsupported claims, malformed structured output, prompt scope drift, and architecture consistency.

## CI baseline
Once application scaffold exists, CI should run:
1. Dependency installation using the committed lockfile.
2. Formatting/lint checks.
3. Type checking.
4. Unit and integration tests.
5. Production build.
6. End-to-end tests in an appropriately provisioned environment.

Do not claim CI is configured until a workflow exists and has run successfully.
