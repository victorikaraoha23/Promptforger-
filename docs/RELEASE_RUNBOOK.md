# PromptForge release and operations runbook

## Release prerequisites

- [ ] The release commit is on `main`; the matching Vercel production deployment is `READY`.
- [ ] Lint, typecheck, unit tests, production build, and Playwright Chromium tests pass. Record skipped tests explicitly.
- [ ] The authenticated lifecycle, cross-user project/blueprint/handoff isolation, and private Storage object isolation suites pass against a dedicated non-production Supabase project.
- [ ] The live AI evaluation suite passes its rubric with no critical failures.
- [ ] Supabase security and performance checks have no unresolved critical findings. Current Supabase organization is Free, so leaked-password protection (Pro+) and automatic daily backups/PITR are unavailable; do not upgrade without a cost decision. Keep this limitation explicit.
- [ ] Production environment variable names and scopes are reviewed without exposing values. **Current blocker:** Vercel Preview and Development Supabase URL/key targets point to the production project. Provision a non-production Supabase project and update Preview/Development credentials plus the staging Auth redirect origin before enabling authenticated CI or sharing previews outside the trusted team.
- [ ] The latest database migration list matches the repository migrations. Apply schema changes through reviewed migrations, never ad hoc production SQL.
- [ ] Configure regular encrypted off-site database exports with `supabase db dump`, retention and a tested restore into a separate project. The Free plan does not include automatic daily backups or PITR.
- [ ] Back up `project-assets` Storage object contents separately; Supabase database backups do not include Storage files. Test at least one object restore.
- [ ] Privacy policy, terms, support contact, signup/confirmation, password recovery, and deletion behavior are reviewed.

## Deploy and smoke-test

1. Merge only an approved pull request after required CI checks pass.
2. Confirm Vercel deployed the exact `main` commit and the deployment is `READY`.
3. Check the landing page, login page, unauthenticated workspace redirect, and core static pages.
4. Verify sign-in and password recovery using a designated test account.
5. Verify one complete project workflow in staging: consultation, blueprint approval, build package, task update, reload, export, and a change-impact review.
6. Confirm no unexpected client errors, failed API requests, or sensitive data in browser or server logs.

## Monitoring

- The scheduled `Production smoke checks` GitHub Action checks public pages and unauthenticated API boundaries daily; run it manually after each production release.
- Use Vercel deployment status and Runtime Errors/Runtime Logs for application failures. Review the latest 24-hour error clusters after a release and investigate new errors by route and deployment.
- Use Supabase Auth, Postgres, and Storage logs for authentication failures, query errors, and upload/download failures.
- Track AI request failures, timeouts, rate limits, usage reservations, and unexpected cost changes. Do not log prompts, uploaded source contents, credentials, or access tokens by default.
- Until alerting is explicitly configured and tested, monitoring is a manual release check—not an assumed notification system.

## Rollback

1. Stop further releases and identify the last known-good production deployment.
2. Use Vercel's deployment rollback/alias rollback to restore that deployment; do not force-push or rewrite Git history.
3. If the release included a database migration, do not assume a code rollback reverses it. Prefer forward-compatible migrations; prepare and review a separate corrective migration if needed.
4. Verify login, project reads, project writes, and AI request behavior after rollback.
5. Record the incident, affected deployment, symptoms, mitigation, and follow-up tests.

## Backup and recovery limitation

The connected `vikara` Supabase organization is on the Free plan. That plan does not include automatic database backups or PITR, and low-activity projects can be paused after seven days. A separate non-production Supabase project is not yet configured. At audit time, the organization already has two active projects (`promptforger` and `ai-social-engine`), filling the default Free-plan limit of two active projects; creating staging requires freeing a project slot or changing plans. Do not pause either project without approval. See [Free project limits](https://supabase.com/docs/guides/platform/project-transfer/requirements#free-project-limit):

- Supabase Free projects do not receive automatic database backups and may pause after seven days of low activity; Pro projects are not automatically paused and include 7 days of daily backups, while Team includes 14 days. See [Supabase database backups](https://supabase.com/docs/guides/platform/backups) and [pricing](https://supabase.com/pricing).
- **Database backups do not include Storage object bytes.** They contain Storage metadata only. PromptForge must separately back up the private `project-assets` bucket and verify object restoration.
- For the current Free plan, use the Supabase CLI to export the database regularly and store encrypted copies outside the repository. A separate staging project is not yet configured; do not run destructive tests against production. Choose a private backup destination and retention period before enabling automation; never upload dumps or user files as public GitHub artifacts. Decide before public launch whether the Free-plan inactivity pause is an acceptable availability risk or whether to budget for a paid always-on project.
- Test restoring both the database and Storage objects into a separate non-production project. Do not mark backup readiness complete based only on the existence of migration files or successful dump creation.
