# PromptForge — Design System

## 1. Product design direction

PromptForge uses an editorial technical-field-notebook identity. The workspace should feel like a considered place to think and organize engineering work—not a generic dark SaaS dashboard and not a code editor.

The visual system combines warm paper surfaces, deep aubergine navigation, muted violet, acid lime, burnt orange and blueprint blue. Use restrained grain, fine rules, diagram-like markers and asymmetrical editorial hierarchy to create character without reducing scanability.

The landing page and workspace share one identity, but their jobs differ:
- The landing page explains the product and earns trust.
- The workspace supports focused, repeatable planning work over longer sessions.

Do not simply transplant marketing layouts into the application. Keep the workspace information-dense, calm, keyboard-accessible and task-oriented.

## 2. Inspiration and product references

### Internal references
- MorphFolio: disciplined spacing, responsive shell, understated borders, grid-based technical texture, and careful light/dark design thinking.
- AI Slop Checker: expressive typographic hierarchy, technical labels, forensic detail, and a distinctive editorial tone.

PromptForge uses its own warm-paper and aubergine palette, with muted violet, acid lime, burnt orange and blueprint blue as restrained accents.

### External references
- [v0](https://v0.app/docs/faqs): useful reference for a developer-oriented workspace, project context, editor/preview separation, and a Next.js + React + TypeScript + Tailwind + shadcn/ui ecosystem.
- [Lovable](https://lovable.dev/build/app-builder): useful reference for communicating a progressive journey from idea description through refinement and integrations. PromptForge applies that clarity to planning and task readiness rather than autonomous app generation.

## 3. Color tokens

| Token | Value | Usage |
|---|---|---|
| Paper background | #F4F0E7 | Main workspace canvas |
| Paper surface | #FFFDF7 | Cards, panels and dialogs |
| Deep aubergine | #2B1D36 | Sidebar and deep surfaces |
| Ink | #2B2032 | Primary text |
| Muted ink | #6F6470 | Secondary text |
| Muted violet | #78628D | Active states and editorial accents |
| Deep violet | #51365F | Strong emphasis |
| Acid lime | #C6E64B | Primary action and positive state |
| Burnt orange | #C96D43 | Caution and selected emphasis |
| Blueprint blue | #4E7F9B | Information and technical context |
| Border | rgba(48, 34, 56, .13) | Dividers and card edges |

Use bright colors for meaningful actions and state. Do not use every accent in every component. Maintain text contrast on paper and aubergine surfaces.

## 4. Typography

- Primary interface text: native sans stack for fast loading and predictable rendering.
- Editorial headings: restrained serif display face for page-level hierarchy, not for dense UI labels.
- Technical labels: ui-monospace for task IDs, metadata, and compact status labels.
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

The workspace is a frontend design preview. Project rows, metrics, recent activity, roadmap phases, prompt examples and credits are illustrative local data. Creating a project only updates local React state and does not persist across reloads. Requirements, architecture, planning, task tracking and settings navigation currently communicate intended product structure; they are not backed by persistence or live workflows.

Do not present this prototype as a working authenticated SaaS until persistence, authorization, and actual workflows are implemented.

## 9. Next UI work

1. Complete and review the editorial workspace shell across desktop and mobile.
2. Project detail and lifecycle views.
3. Discovery, requirements and clarification interface.
4. Architecture review and explicit approval.
5. Roadmap editor, task dependencies and prompt generation.
6. Task progress, blockers and developer-reported verification evidence.
7. Settings, usage and account controls.
8. Connect the UI to authenticated persistence and real workflows only after the data and authorization model is implemented.
9. Full responsive and accessibility review.
