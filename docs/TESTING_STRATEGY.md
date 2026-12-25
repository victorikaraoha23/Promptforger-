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

## Authenticated browser workflow

The authenticated Playwright workflow uses a dedicated Supabase test account. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` as GitHub Actions repository variables, and set `E2E_TEST_EMAIL` and `E2E_TEST_PASSWORD` as repository secrets, to enable it in CI. The test account must be a dedicated, confirmed account—not a personal account. The test creates and deletes a uniquely named project, so it should run only against a non-production test project where possible. When the project configuration or credentials are absent, Playwright reports the authenticated test as skipped while the public and unauthenticated security suite continues to run.

## Full planning workflow coverage

The authenticated browser workflow exercises discovery generation and approval, architecture generation and approval, roadmap generation, task-status persistence after a full page reload, and Markdown build-plan download. It uses deterministic schema-valid AI fixtures when `CI=true` and `PROMPTFORGE_TEST_AI=true`; the fixture path is disabled on Vercel deployments. No AI Gateway request or model usage is made by this test. The test still uses a real authenticated Supabase session and writes planning records to the configured test database.

Keep `E2E_TEST_EMAIL` and `E2E_TEST_PASSWORD` scoped to a dedicated confirmed test user, and point `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` at a non-production Supabase project. The test deletes only the uniquely named project it creates. Without those credentials, the authenticated browser test is skipped; unauthenticated route and public-page coverage still runs.
