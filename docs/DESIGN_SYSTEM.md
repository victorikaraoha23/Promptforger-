# PromptForge — Design System

## 1. Product design direction

PromptForge should feel like a focused engineering workbench: calm enough for long sessions, expressive enough to feel memorable, and clear enough for people who are new to software development.

The visual identity is intentionally different from a generic white SaaS dashboard. It uses a deep ink canvas, electric violet as the primary interaction color, acid lime for progress and positive signals, and restrained cyan/coral accents for category differentiation.

Do not copy another product's layout or brand. Use references for interaction patterns and technical conventions only.

## 2. Inspiration and product references

### Internal references
- MorphFolio: disciplined spacing, responsive shell, understated borders, grid-based technical texture, and careful light/dark design thinking.
- AI Slop Checker: expressive typographic hierarchy, technical labels, forensic detail, and a distinctive editorial tone.

PromptForge does not reuse their pink palette. Its own palette is violet + acid lime on deep ink.

### External references
- [v0](https://v0.app/docs/faqs): useful reference for a developer-oriented workspace, project context, editor/preview separation, and a Next.js + React + TypeScript + Tailwind + shadcn/ui ecosystem.
- [Lovable](https://lovable.dev/build/app-builder): useful reference for communicating a progressive journey from idea description through refinement and integrations. PromptForge applies that clarity to planning and task readiness rather than autonomous app generation.

## 3. Color tokens

| Token | Value | Usage |
|---|---|---|
| Background | #171521 | Main application canvas |
| Deep background | #12111B | Sidebar and deep surfaces |
| Panel | #201E2C | Cards and content panels |
| Raised panel | #272435 | Modals and elevated surfaces |
| Primary violet | #A78BFA | Primary brand and active navigation |
| Strong violet | #8B5CF6 | Emphasis and gradient anchors |
| Acid lime | #D9FB78 | Primary CTA, completion, positive signal |
| Cyan | #75D9E8 | Secondary category accent |
| Coral | #FF8E86 | Warning/category accent |
| Text | #F4F1FF | Primary text |
| Muted | #A39DB8 | Secondary text |
| Subtle | #777188 | Tertiary text |
| Border | rgba(230,225,255,.105) | Dividers and card edges |

Keep bright colors for meaningful actions and state. Do not use every accent in every component.

## 4. Typography

- Primary: native system sans stack for fast loading and predictable rendering.
- Technical labels: ui-monospace for task IDs, metadata, and compact status labels.
- Headlines: tight tracking and moderate weight; avoid oversized marketing typography inside the workspace.
- Body copy: concise, plain-language explanations. Engineering terminology should be explained when it affects a user decision.

## 5. Layout

- Desktop: fixed-width 248px workspace sidebar, 76px topbar, centered content area capped around 1160px.
- Tablet: sidebar narrows and content padding reduces.
- Mobile: sidebar becomes an off-canvas drawer with a scrim; content becomes one column.
- Main content should preserve a clear hierarchy: page purpose, primary action, status/context, then work content.

## 6. Components

Use shadcn/ui conventions and Radix primitives for accessible behavior, with PromptForge-specific styling. Use Lucide for icons.

Initial primitives:
- Button variants: primary, secondary, icon.
- Dialog: Radix-based modal with focus management, Escape handling, and accessible title/description.
- Cards and panels: consistent border, surface, and radius tokens.
- Status indicators: explicit labels, not color alone.
- Progress indicators: only show real values once backed by persisted data.

Avoid a large prebuilt visual theme. Compose a small set of reusable primitives and product-specific patterns.

## 7. Interaction rules

- Every visible control must have a real action or be clearly disabled.
- Dialogs must manage focus and support Escape/close behavior.
- Buttons must expose disabled/loading states when operations are asynchronous.
- Preserve keyboard focus visibility.
- Respect prefers-reduced-motion.
- On mobile, navigation must be dismissible and must not cause horizontal overflow.
- Sample/demo metrics must be explicitly labeled until connected to real data.

## 8. Current implementation boundary

The initial dashboard is a frontend prototype. Project rows, metrics, recent activity, roadmap phases, and credits are illustrative local data. Creating a project only updates local React state and does not persist across reloads.

Do not present this prototype as a working authenticated SaaS until persistence, authorization, and actual workflows are implemented.

## 9. Next UI work

1. Public marketing landing page.
2. Authentication screens and onboarding.
3. New project intake and source upload states.
4. AI analysis and clarification interface.
5. Architecture review and approval.
6. Roadmap editor and dependency states.
7. Prompt detail/workspace with copy and export.
8. Task progress, blockers, and evidence.
9. Settings, usage, and billing screens.
10. Full responsive and accessibility review.
