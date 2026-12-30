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
CI runs dependency installation, lint, type checking, unit tests, a production build, and Playwright browser tests. The authenticated Playwright job starts an isolated local Supabase stack and applies every committed migration before the app is built and tested.

## Authenticated browser workflow

GitHub Actions uses an ephemeral Supabase stack started by the Supabase CLI on the hosted runner. The workflow does not connect to any hosted Supabase project and requires no Supabase repository variables, test-account secrets, or paid database branches.

The workflow initializes the local CLI configuration at runtime, overrides the generated project ID with a stable DNS-safe identifier for Docker service discovery, starts the default local Supabase service stack, and applies the repository migrations. It creates two confirmed, disposable Auth users through the local Auth admin API. Their credentials are generated per workflow run, passed to Playwright through the runner's temporary environment, and never stored as repository secrets. The local service-role key is used only in the provisioning step and is not persisted to later workflow steps.

The application is built against the local stack because Next.js embeds `NEXT_PUBLIC_*` values at build time. The same local URL and publishable key are supplied to the Playwright web server. The stack is stopped and its data volumes are deleted even when tests fail.

The authenticated suite creates and permanently deletes uniquely named projects. It verifies the current product journey: create a project from an idea, run the engineering consultation using deterministic CI fixtures, approve the immutable blueprint, generate the implementation package from that blueprint, verify database lineage, update a task, reload, and verify that the task status persists. It also checks the desktop sidebar's independent scrolling behavior.

The consultation fixture is enabled only for local/CI execution when both `CI=true` and `PROMPTFORGE_TEST_AI=true`; Vercel deployments explicitly disable it. The roadmap generator uses the same deterministic fixture path. These tests do not call AI Gateway or consume model usage.

The same job creates a second authenticated owner and verifies that the second account cannot read the first owner's project or blueprint and receives a not-found response from the project handoff API. No manual account maintenance is required.

For local manual runs, authenticated tests remain opt-in: provide a dedicated non-production Supabase URL, publishable key, and two confirmed test accounts through the documented `E2E_TEST_*` environment variables. Never point destructive authenticated tests at production. A hard guard rejects the production Supabase host.

## Security regression coverage

The authenticated lifecycle test verifies that a signed-in project owner cannot write directly to `project_generation_locks` or `generation_usage_reservations`; those writes must go through the guarded database RPCs.

Cross-owner isolation is tested using two separate Auth users in the same isolated local project. Cross-account Storage object-download isolation remains a separate outstanding test and must be added before claiming complete Storage authorization coverage.

## Remaining test gaps

- Add a cross-account Storage download test using a private object and the actual project upload policy.
- Run the five live AI evaluation cases in `docs/AI_EVALUATION.md` against the configured provider/model and score the outputs. Deterministic fixtures do not replace live model evaluation.
- Keep production backup/restore, monitoring, and staging environment isolation tracked separately in the release runbook.
