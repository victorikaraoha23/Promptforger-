import { z } from "zod";

export const changeImpactSchema = z.object({
  summary: z.string().min(10).max(1200),
  recommendation: z.string().min(10).max(1600),
  items: z.array(z.object({
    area: z.enum(["requirements", "architecture", "data", "security", "integrations", "roadmap", "documentation"]),
    change: z.string().min(5).max(500),
    impact: z.string().min(8).max(700),
    action: z.enum(["add", "update", "remove", "review", "no_change"]),
    affectedTaskKeys: z.array(z.string().min(1).max(80)).max(40),
  })).max(30),
  preservedTaskKeys: z.array(z.string().min(1).max(80)).max(200),
  risks: z.array(z.string().min(8).max(500)).max(12),
  assumptions: z.array(z.string().min(5).max(400)).max(12),
  approvalNotes: z.array(z.string().min(5).max(400)).max(12),
});
export type ChangeImpactPlan = z.infer<typeof changeImpactSchema>;

export function buildChangeImpactPrompt(input: {
  request: string;
  projectContext: string;
  requirements: Array<{ id: string; title: string; description: string; category: string; priority: string; acceptance_criteria: string; status: string }>;
  blueprint: unknown;
  tasks: Array<{ task_key: string; title: string; status: string; phase: string; description: string }>;
  analyses: Array<{ kind: string; version: number; content: unknown }>;
}) {
  return `A project owner wants to change an already approved software blueprint. Assess impact only; do not implement or approve anything.

CHANGE REQUEST:
${input.request}

CURRENT PROJECT BRIEF AND CONTEXT (authoritative over older blueprint text):
${input.projectContext}

CURRENT ACTIVE REQUIREMENTS (authoritative; superseded requirements are excluded):
${JSON.stringify(input.requirements)}

CURRENT APPROVED BLUEPRINT:
${JSON.stringify(input.blueprint)}

EXISTING IMPLEMENTATION TASKS (task keys are stable identifiers):
${JSON.stringify(input.tasks)}

CURRENT PLANNING ARTIFACTS:
${JSON.stringify(input.analyses)}

Produce a precise impact plan. Identify affected requirements, architecture, data, security, integrations, roadmap and documentation. Use task keys exactly as supplied. Completed tasks are immutable: never recommend deleting or rewriting completed work; mark them preserved and explain any follow-up work needed. Preserve in-progress work unless the requested change makes it unsafe or invalid; flag that for owner review. Do not invent task keys. If an area is unaffected, omit it rather than manufacturing work. Distinguish additive changes from breaking changes. Prefer the smallest safe change. Explain consequences in plain language. Include risks, assumptions and what the owner is approving. This is a proposal only; no project data or tasks may be changed by this assessment.`;
}


// Keep the provider-facing JSON schema deliberately shallow. Strict size and
// length limits remain enforced by changeImpactSchema after generation; sending
// all of those bounds to constrained-output providers can exceed their schema
// state limits and make the entire change-impact feature unavailable.
export const changeImpactGenerationSchema = z.object({
  summary: z.string(),
  recommendation: z.string(),
  items: z.array(z.object({
    area: z.enum(["requirements", "architecture", "data", "security", "integrations", "roadmap", "documentation"]),
    change: z.string(),
    impact: z.string(),
    action: z.enum(["add", "update", "remove", "review", "no_change"]),
    affectedTaskKeys: z.array(z.string()),
  })),
  preservedTaskKeys: z.array(z.string()),
  risks: z.array(z.string()),
  assumptions: z.array(z.string()),
  approvalNotes: z.array(z.string()),
});
