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

The authenticated Playwright workflow uses a dedicated Supabase test account. Set `E2E_SUPABASE_URL` and `E2E_SUPABASE_PUBLISHABLE_KEY` as GitHub Actions repository variables, and set `E2E_TEST_EMAIL` and `E2E_TEST_PASSWORD` as repository secrets, to enable it in CI. The workflow maps the dedicated E2E variables into both the Next.js build and the browser-test runtime; it does not reuse the general `NEXT_PUBLIC_SUPABASE_*` variables. The test account must be a dedicated, confirmed account—not a personal account. The test creates and deletes a uniquely named project, so it runs only against a dedicated non-production test project. A hard guard rejects the known production Supabase host even if test credentials are accidentally configured against it. When the project configuration or credentials are absent, Playwright reports the authenticated test as skipped while the public and unauthenticated security suite continues to run.

## Full project lifecycle coverage

The authenticated Playwright workflow uses a dedicated, confirmed Supabase test account and a non-production Supabase project. It verifies the current product journey: create a project from an idea, run the engineering consultation using deterministic CI fixtures, approve the immutable blueprint, generate the implementation package from that blueprint, verify database lineage, update a task, reload, and verify that the task status persists. It also checks the desktop sidebar's independent scrolling behavior.

The consultation fixture is enabled only for local/CI execution when both `CI=true` and `PROMPTFORGE_TEST_AI=true`; Vercel deployments explicitly disable it. The roadmap generator uses the same deterministic fixture path. These tests do not call AI Gateway or consume model usage, but they do write real records to the configured Supabase test database.

The workflow creates a uniquely named project and permanently deletes only that project during cleanup. Keep the credentials scoped to a dedicated test account, and never point this destructive test at a production database. If credentials are absent, the authenticated tests are reported as skipped; public and unauthenticated security coverage still runs. A green run with skipped authenticated tests is not evidence that the signed-in project lifecycle has passed.

The change-impact approval workflow remains a separate authenticated test target because its generated assessment currently uses the live structured-output provider rather than a deterministic fixture. Do not enable that test in CI until a deterministic change-impact fixture is added or a controlled AI evaluation environment is provisioned.


## Security regression coverage

The authenticated lifecycle test also verifies that a signed-in project owner cannot write directly to `project_generation_locks` or `generation_usage_reservations`; those writes must go through the guarded database RPCs. A separate two-account cross-owner test remains required before production release and must run against a dedicated non-production Supabase project.

The cross-owner isolation test additionally requires `E2E_TEST_SECOND_EMAIL` and `E2E_TEST_SECOND_PASSWORD` for a second dedicated, confirmed account in the same non-production Supabase project. It verifies that the second account receives empty PostgREST results for the first account's project and blueprint and receives a not-found response from the project handoff API.
