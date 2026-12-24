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
