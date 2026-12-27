# PromptForge — Product Requirements Document

## 1. Product summary

PromptForge is an AI-powered development planning platform for people building software with AI coding tools, especially vibe coders and solo developers. It converts an idea or existing project context into a structured, dependency-aware plan of small, testable implementation tasks. Each task includes a detailed coding prompt and objective verification instructions.

## 2. Problem

AI coding tools can generate code quickly, but users often struggle to define requirements, choose a coherent architecture, sequence work, preserve context, and recognize whether implementation is actually complete. Large, underspecified prompts encourage inconsistent architecture, missed requirements, and difficult debugging.

## 3. Product promise

Build better software with AI, one verified step at a time.

## 4. Target users

- Solo developers and indie hackers using AI coding tools.
- Vibe coders who can describe a product but need help planning its engineering.
- Developers starting new projects or improving existing repositories.
- Small teams that need a shared implementation plan (team collaboration is post-MVP).

## 5. Product principles

- Plan before implementation.
- Ask targeted questions instead of silently inventing requirements.
- Keep architecture decisions explicit and user-approved.
- Break work into atomic, ordered, testable tasks.
- Preserve context across sessions and plan revisions.
- Be honest about verification: user-reported evidence is not the same as independently observed test execution.
- Keep the interface understandable to non-experts.

## 6. Core user journey

PromptForge is one continuous project workflow, not a set of separate AI tools.

1. User creates an account and starts a project.
2. User describes the idea in plain language and optionally adds a README, GitHub URL, screenshots, or specification files.
3. One continuous AI consultation interprets the brief, identifies uncertainty, asks only material clarification questions, and develops a product specification plus recommended technical direction.
4. User reviews the proposal, edits or challenges it through the same conversation, and explicitly approves the blueprint.
5. PromptForge generates the implementation package: phased roadmap, milestones, ordered tasks, dependencies, acceptance criteria, verification instructions, and atomic coding prompts.
6. The approved project outputs are available as readable artifacts and portable build-document exports. The user can copy prompts individually or export the plan.
7. User executes prompts in their chosen coding assistant and manages progress in one project workspace: next eligible tasks, in-progress work, blockers, notes, and verification evidence.
8. After approval, the same consultation composer accepts change requests. PromptForge assesses impact against the approved blueprint and existing work; a proposal is reviewed and explicitly approved before any safe-to-change project artifacts are updated.
9. User can export project context for a coding-agent handoff and return later without losing decisions, task history, or evidence.

The workspace should make the next action obvious, keep one primary AI conversation per project, and hide internal planning mechanics unless the user needs them. Requirements and architecture are sections of the approved product direction, not separate AI chat experiences.


## 7. MVP functional requirements

### Project management
- Create, rename, archive, and delete projects with appropriate confirmation.
- Show project status and last activity.
- Keep each project's sources, decisions, roadmap, prompts, and progress isolated.

### Project intake
- Accept plain-language ideas and pasted text.
- Accept README and specification files.
- Support multiple source uploads in one submission.
- Initial document formats to validate during implementation: PDF, DOCX, TXT, and Markdown.
- Support GitHub repository URLs as references; repository inspection is a distinct integration and must not be implied by URL submission alone.
- Track per-source processing status and actionable failures.
- Validate file type, size, and content; use private storage and authorized access.
- Preserve source provenance so analysis can be traced to its inputs.
- Website scraping and image understanding require explicit supported ingestion pipelines; do not claim unsupported formats are analyzed.

### Requirements discovery
- Extract functional and non-functional requirements.
- Identify actors, roles, permissions, core workflows, integrations, data entities, constraints, and assumptions.
- Identify ambiguity, conflicts, and missing information.
- Ask focused clarification questions and incorporate answers.
- Let users review and edit the resulting requirements.

### Architecture planning
- Recommend an appropriate stack and architecture based on project requirements and constraints.
- Explain rationale, trade-offs, risks, and alternatives.
- Cover data model, APIs, authentication, storage, integrations, security, and deployment where relevant.
- Allow review and editing.
- Require explicit user approval before roadmap/prompt generation.

### Roadmap
- Organize work into phases and atomic tasks.
- Represent dependencies and blockers.
- Identify tasks that can safely run in parallel.
- Allow users to edit and approve the roadmap.
- Prevent a task from becoming eligible while required prerequisites are incomplete.

### Atomic prompts
Each generated prompt must include:
- Objective and expected outcome.
- Project context and relevant architecture decisions.
- Prerequisites and dependency references.
- Files or areas to inspect (not fabricated exact files).
- Specific implementation instructions and constraints.
- Security and compatibility requirements where relevant.
- Acceptance criteria.
- Verification commands/instructions and expected evidence.
- Explicit scope boundaries and a stop/report condition.

Prompts must be understandable when copied individually while preserving project-wide consistency.

### Progress and continuity
- Track not started, ready, in progress, blocked, and completed states.
- Record notes, blockers, test commands, outcomes, and evidence supplied by the user.
- Distinguish user-reported evidence from automatically collected evidence.
- Maintain architecture decisions and prompt revisions.
- On requirement or architecture changes, identify affected tasks and prompts for review.
- Provide a reliable resume-project summary.

### Export
- Copy individual prompts.
- Export prompts and roadmaps as Markdown.
- Keep initial exports tool-agnostic; do not require a proprietary coding-agent integration.

## 8. Explicit non-goals for MVP

- Autonomous code execution in user repositories.
- Automatic commits, pushes, merges, or deployments.
- Claims of independently verified test success without an execution integration and evidence.
- Full GitHub App integration or repository write permissions.
- Team collaboration and organization administration.
- Complex agent orchestration.

## 9. Quality attributes

- Secure project and source isolation.
- Predictable, validated AI output schemas.
- Resilient handling of provider errors, timeouts, and rate limits.
- Accessible, responsive UI with loading, empty, error, retry, and success states.
- Clear cost and usage controls for AI operations.
- Observable failures without leaking secrets or private content.
- Maintainable architecture suitable for a solo developer.

## 10. MVP success measures

Instrument these events before setting numeric targets:
- Project creation completion.
- Source ingestion success/failure by format.
- Requirements analysis completion.
- Clarification completion.
- Architecture approval rate.
- Roadmap generation completion.
- Prompt copy/export rate.
- Task progress updates.
- Project return/resume rate.
- AI cost per completed plan.

Do not invent baseline conversion or retention targets before collecting usage data.

## 11. Open product decisions

- Supported upload size and page limits.
- Whether initial website URL intake includes scraping or only metadata/reference.
- AI model/provider and cost policy.
- Free and paid plan quotas and payment provider.
- Retention and deletion policy for uploaded source files.
- Whether user accounts are required before project intake.
