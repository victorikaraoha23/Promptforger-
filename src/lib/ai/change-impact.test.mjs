import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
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
    request: "Add customer reports.",
    projectContext: "Updated brief: add reporting for account owners.",
    requirements: [{ id: "req-1", title: "Account reporting", description: "Owners can export reports.", category: "Functional", priority: "Must", acceptance_criteria: "CSV export", status: "Approved" }],
    blueprint: { productSummary: "Core app" },
    tasks: [{ task_key: "TASK-1", title: "Core workflow", status: "completed", phase: "Core", description: "Build core workflow" }],
    analyses: []
  });
  assert.match(prompt, /Completed tasks are immutable/);
  assert.match(prompt, /Do not invent task keys/);
  assert.match(prompt, /Assess impact only/);
  assert.match(prompt, /Updated brief: add reporting for account owners/);
  assert.match(prompt, /Account reporting/);
  assert.match(prompt, /CURRENT PROJECT BRIEF AND CONTEXT/);
  assert.match(prompt, /CURRENT ACTIVE REQUIREMENTS/);
});


test("provider schema omits nested bounds while strict application limits remain enforced", () => {
  const output = {
    summary: "A valid summary that exceeds the application limit " + "x".repeat(1200),
    recommendation: "A valid recommendation with enough detail.",
    items: [{
      area: "roadmap",
      change: "A valid change description " + "x".repeat(600),
      impact: "A valid impact description " + "x".repeat(800),
      action: "add",
      affectedTaskKeys: ["TASK-" + "x".repeat(100), ...Array.from({ length: 45 }, (_, index) => `TASK-${index}`)],
    }, ...Array.from({ length: 31 }, () => ({
      area: "requirements", change: "A valid change description", impact: "A valid impact description",
      action: "review", affectedTaskKeys: [],
    }))],
    preservedTaskKeys: Array.from({ length: 201 }, (_, index) => `TASK-${index}`),
    risks: [], assumptions: [], approvalNotes: [],
  };
  assert.equal(changeImpactGenerationSchema.safeParse(output).success, true);
  assert.equal(changeImpactSchema.safeParse(output).success, false);
});

test("change approval migration rebases only the latest blueprint against a current proposal snapshot", async () => {
  const migration = await readFile(new URL("../../../supabase/migrations/20270102144502_restore_hardened_change_blueprint_rebase.sql", import.meta.url), "utf8");
  const initialMigration = await readFile(new URL("../../../supabase/migrations/20270102144139_rebase_stale_blueprint_after_context_change.sql", import.meta.url), "utf8");
  assert.equal(initialMigration, migration);
  assert.match(migration, /v_source\.version <> v_proposal\.source_blueprint_version/);
  assert.doesNotMatch(migration, /v_source\.context_version\s*<>\s*v_project\.context_version/);
  assert.match(migration, /v_proposal\.project_snapshot->>'contextVersion'\)::integer <> v_project\.context_version/);
  assert.match(migration, /v_source\.version <> \(select max\(version\)/);
  const proposalRead = migration.match(/select \* into v_proposal[\s\S]*?;/i)?.[0] ?? "";
  const sourceRead = migration.match(/select \* into v_source[\s\S]*?;/i)?.[0] ?? "";
  assert.doesNotMatch(proposalRead, /for update/i);
  assert.doesNotMatch(sourceRead, /for update/i);
  assert.match(migration, /dependency_reachability/);
  assert.match(migration, /count\(\*\)::integer as depth/);
  assert.match(migration, /order by case when changes\.value->>'action'='supersede'/);
});
