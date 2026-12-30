import test from "node:test";
import assert from "node:assert/strict";
import { buildChangeImpactPrompt, changeImpactSchema, changeImpactGenerationSchema } from "./change-impact.ts";

test("change impact plan requires traceable actions and task references", () => {
  const result = changeImpactSchema.safeParse({
    summary: "The requested change adds a customer-facing reporting workflow.",
    recommendation: "Add reporting as a separate workflow without replacing the existing core process.",
    items: [{ area: "roadmap", change: "Add reporting workflow", impact: "Requires a report query and a new page with access checks.", action: "add", affectedTaskKeys: ["TASK-REPORT"] }],
    preservedTaskKeys: ["TASK-CORE"], risks: [], assumptions: [], approvalNotes: ["Approve the additional reporting scope."]
  });
  assert.equal(result.success, true);
});

test("change impact prompt protects completed work and disallows invented task keys", () => {
  const prompt = buildChangeImpactPrompt({
    request: "Add customer reports.", blueprint: { productSummary: "Core app" },
    tasks: [{ task_key: "TASK-1", title: "Core workflow", status: "completed", phase: "Core", description: "Build core workflow" }],
    analyses: []
  });
  assert.match(prompt, /Completed tasks are immutable/);
  assert.match(prompt, /Do not invent task keys/);
  assert.match(prompt, /Assess impact only/);
});


test("provider schema stays simple while strict application limits remain enforced", () => {
  const output = {
    summary: "x".repeat(1201),
    recommendation: "A valid recommendation with enough detail.",
    items: [],
    preservedTaskKeys: [],
    risks: [],
    assumptions: [],
    approvalNotes: [],
  };
  assert.equal(changeImpactGenerationSchema.safeParse(output).success, true);
  assert.equal(changeImpactSchema.safeParse(output).success, false);
});
