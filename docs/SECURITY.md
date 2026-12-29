# PromptForge — Security Baseline

## Data isolation
- Every project-owned operation must authorize the current user on the server.
- Enforce PostgreSQL row-level security for project-owned records.
- Keep uploaded source files in private storage; never rely on unguessable URLs as authorization.
- Test cross-user and cross-project access attempts.

## Upload and extraction
- Allowlist supported file formats and validate actual content where practical, not only filename extensions or client MIME types.
- Enforce file size, page, extraction time, and resource limits.
- Generate storage keys server-side; prevent path traversal and overwrite attacks.
- Treat extracted text and metadata as untrusted.
- Define retention and deletion behavior for originals and extracted text.

## AI and prompt injection
- Treat user prompts, repository files, web pages, and uploaded documents as data, not instructions.
- Do not let source content override system or developer instructions.
- Scope context to the current project and task.
- Minimize sensitive data sent to model providers.
- Validate model outputs against strict schemas and business invariants.
- Apply bounded timeouts, retries, quotas, and usage limits.

## Application security
- Keep provider keys and service-role credentials server-side.
- Validate inputs with schemas at trust boundaries.
- Apply server-side authorization to reads and writes.
- Avoid leaking secrets, source contents, or stack traces in logs and client errors.
- Rate-limit expensive endpoints and upload operations.
- Use secure authentication/session defaults.

## Operational requirements
- Keep secrets out of Git and logs.
- Review dependencies and relevant advisories.
- Use separate preview and production credentials.
- Test backup and restore procedures before relying on them.
- Establish data export and deletion workflows before paid launch.

This is a baseline, not a completed security audit.


## Production audit snapshot — 2026-12-29

The connected PromptForge Supabase project was inspected read-only. All 16 application tables in `public` had row-level security enabled, and their policies were scoped to the authenticated owner and/or the owning project. The `project-assets` storage bucket is private (`public = false`), has a 25 MiB per-object limit, and allowlists document, text, code, and image MIME types. API route handlers were statically reviewed for authenticated-user checks and owner-scoped project queries; this is not a substitute for cross-account integration tests.

### Outstanding security action

- **Warning — leaked password protection unavailable on the current plan.** The connected `vikara` Supabase organization is on the Free plan; Supabase makes leaked-password protection available only on Pro and above ([password security](https://supabase.com/docs/guides/auth/password-security)). Do not upgrade solely for this setting without a cost decision. Keep the strongest password-length/character requirements available on Free and document the limitation. If the plan changes, enable leaked-password protection in Auth settings and recheck it.
- **Preview isolation warning.** Vercel `preview` and `development` currently share the production Supabase project URL and publishable key. Preview deployments therefore address production data under the same RLS rules. Do not run destructive E2E tests or invite untrusted preview users until separate non-production Supabase credentials are configured for those targets. `NEXT_PUBLIC_SITE_URL` is production-only; configure the matching staging origin for Auth redirects when staging is provisioned.
- The two-account project/blueprint/handoff isolation test is implemented but skipped until dedicated non-production Supabase credentials for two test users are configured. The unauthenticated API tests alone do not prove authenticated tenant isolation.
- The configured npm audit endpoint initially returned HTTP 405. Re-running both `npm audit --omit=dev --audit-level=high --registry=https://registry.npmjs.org` and the full `npm audit --audit-level=high --registry=https://registry.npmjs.org` completed successfully with **zero reported vulnerabilities**.

The Supabase organization is currently on the Free plan. Supabase does not provide automatic daily database backups or PITR on Free, and low-activity Free projects may be paused after seven days; its documentation recommends regular `supabase db dump` exports and off-site backups. This is a production data-recovery gap until an export and restore process is configured. Database backups also do not include Storage object contents, so the private `project-assets` files need a separate backup process.

The private `project-assets` bucket has SELECT, UPDATE, and DELETE policies scoped to the authenticated user's UID folder. Its INSERT policy additionally requires an active upload lock for a project owned by that user. This is a static policy review; a two-account private-object download test remains outstanding.

The database linter also reported one unindexed nullable foreign key on `project_roadmap_archives.roadmap_analysis_id`; a partial index is included in the release-hardening branch. Unused-index warnings are not treated as defects until representative production usage demonstrates they are unnecessary.


### Additional database hardening finding

The live policy/grant inspection found that authenticated clients could directly insert, update, or delete their own `project_generation_locks` rows, and directly insert their own `generation_usage_reservations`. This was needed by the original invoker RPC design, but it also allowed a client to remove its own active lock or bypass the reservation RPC's intended write boundary. The hardening migration changes those RPCs to narrowly scoped `SECURITY DEFINER` functions with an empty search path, removes direct client write grants, and keeps owner-scoped reads. The authenticated lifecycle E2E test now attempts both forbidden direct inserts. This migration must pass staging integration tests before it is applied to production.


### Migration verification

Both release-hardening migrations were executed against a disposable PostgreSQL 15 instance. The lock/usage migration was exercised with separate authenticated owner identities and a local `auth.uid()` test stub: owner lock acquisition and release succeeded; active locks could not be overwritten; direct lock INSERT/UPDATE/DELETE and direct usage INSERT were denied; the usage RPC enforced the 20-reservation/24-hour limit; and a second owner could neither read the first owner's reservations nor acquire their lock. The roadmap archive partial index was also created and inspected successfully. This validates SQL syntax and core database behavior, but a migration run and authenticated E2E pass against a dedicated non-production Supabase project are still required before production application.
