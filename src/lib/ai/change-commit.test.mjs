import test from "node:test";
import assert from "node:assert/strict";
import { applyBlueprintPatch, applyTaskChangesToRoadmap, buildChangeCommitPrompt, changeCommitGenerationSchema, changeCommitSchema, partitionAffectedTaskKeys } from "./change-commit.ts";

const baseRoadmap = {
  phases: [{ key: "foundation", title: "Foundation", objective: "Establish the project foundation." }, { key: "core", title: "Core workflow", objective: "Build the core workflow." }],
  tasks: [
    { key: "setup-db", phaseKey: "foundation", title: "Set up database", description: "Create the project database schema.", priority: "Must", acceptanceCriteria: ["Schema exists and is validated.", "Ownership is enforced."], verification: "Run schema and RLS tests.", prompt: "A sufficiently detailed implementation prompt for the database schema and ownership checks.", dependsOn: [] },
    { key: "auth-flow", phaseKey: "core", title: "Build auth flow", description: "Implement the user authentication flow.", priority: "Must", acceptanceCriteria: ["Users can sign in.", "Sessions are secure."], verification: "Run authentication tests.", prompt: "A sufficiently detailed implementation prompt for the authentication workflow and secure sessions.", dependsOn: ["setup-db"] },
    { key: "profile-page", phaseKey: "core", title: "Build profile page", description: "Create the profile page.", priority: "Should", acceptanceCriteria: ["Profile renders.", "Profile can be edited."], verification: "Run profile tests.", prompt: "A sufficiently detailed implementation prompt for the profile page and edit workflow.", dependsOn: ["auth-flow"] },
    { key: "billing-page", phaseKey: "core", title: "Build billing page", description: "Create the billing page.", priority: "Should", acceptanceCriteria: ["Billing page renders.", "Access is protected."], verification: "Run billing tests.", prompt: "A sufficiently detailed implementation prompt for the billing page and protected access.", dependsOn: ["auth-flow"] },
  ],
};

const validBlueprint = {
  productSummary: "A product that helps independent teams coordinate customer work.",
  targetUsers: [{ role: "Team member", need: "Understand and complete assigned work." }],
  coreCapabilities: [{ name: "Work tracking", outcome: "See and update the state of customer work.", priority: "Must" }],
  architecture: { style: "A modular web application", components: [{ name: "Web app", responsibility: "Provides the product interface and server-side workflows." }], stack: [{ layer: "Web", choice: "Next.js", reason: "Keeps the first release in one maintainable codebase." }], dataModel: [{ entity: "Workspace", purpose: "Groups related team activity and records." }], integrations: [] },
  securityAndPrivacy: ["Enforce authentication and owner-scoped access on all project records."],
  risks: [{ risk: "Users may skip onboarding.", response: "Keep initial setup short and test completion with new users." }],
  assumptions: ["The first release serves a single small team."],
  openQuestions: [],
  deliveryApproach: [{ phase: "Foundation", outcome: "Set up the project and core data model." }, { phase: "Core experience", outcome: "Deliver the main workflow end to end." }],
  costAndComplexity: "Keep infrastructure simple and defer paid services until a real need is validated.",
};

const validTaskChange = {
  action: "add", key: "reporting-page", phase: "Core workflow", title: "Build reporting page",
  description: "Create the customer reporting page.", priority: "Should",
  acceptanceCriteria: ["Reports load.", "Access is scoped to the account."],
  verification: "Test report data access.",
  prompt: "Implement a self-contained customer reporting page with account-scoped data access and tests for cross-account isolation.",
  dependsOn: ["auth-flow"],
};

const validPayload = {
  assistantMessage: "The change adds the reporting workflow while preserving the existing authentication and account boundaries.",
  blueprintPatch: { productSummary: "A product that helps independent teams coordinate customer work with reporting." },
  taskChanges: [validTaskChange],
  requirementChanges: [],
};

test("applies scoped task updates, additions and superseding to the roadmap", () => {
  const result = applyTaskChangesToRoadmap({ roadmap: baseRoadmap, changes: [
    { action: "update", taskKey: "profile-page", title: "Build public profile", description: "Create a public profile page.", priority: "Must", acceptanceCriteria: ["Public profile renders.", "Private fields remain hidden."], verification: "Test profile privacy and rendering.", prompt: "Replace the old private-profile instructions with public profile behavior, explicitly prevent private fields from rendering, and add privacy and rendering tests." },
    { action: "supersede", taskKey: "billing-page", reason: "Billing is removed from the approved first release." },
    validTaskChange,
  ] });
  assert.equal(result.tasks.length, 4);
  assert.equal(result.tasks.find((task) => task.key === "profile-page").title, "Build public profile");
  assert.equal(result.tasks.find((task) => task.key === "profile-page").prompt, "Replace the old private-profile instructions with public profile behavior, explicitly prevent private fields from rendering, and add privacy and rendering tests.");
  assert.equal(result.tasks.some((task) => task.key === "billing-page"), false);
  assert.equal(result.tasks.find((task) => task.key === "reporting-page").dependsOn[0], "auth-flow");
  assert.equal(result.phases.length, 2);
});

test("adds a new phase only when a changed task needs one", () => {
  const result = applyTaskChangesToRoadmap({ roadmap: baseRoadmap, changes: [{ ...validTaskChange, phase: "Analytics", key: "analytics-export", title: "Export analytics", description: "Export the account analytics data.", prompt: "Implement a CSV analytics export with account-scoped data and tests for data isolation." }] });
  assert.equal(result.phases.length, 3);
  assert.equal(result.tasks.find((task) => task.key === "analytics-export").phaseKey, "analytics");
});

test("change commit prompt protects completed and in-progress work and states strict field limits", () => {
  const prompt = buildChangeCommitPrompt({ request: "Add reports", blueprint: {}, impactPlan: {}, tasks: [], taskCatalog: [], requirements: [] });
  assert.match(prompt, /completed or in_progress are immutable/);
  assert.match(prompt, /Never delete implementation history/);
  assert.match(prompt, /smallest safe patch/);
  assert.match(prompt, /2–8 acceptance criteria/);
  assert.match(prompt, /refreshed complete raw-roadmap coding prompt/);
  assert.match(prompt, /prompt-only changes/);
  assert.match(prompt, /never copy stale instructions unchanged/);
  assert.match(prompt, /at most 4 task changes and 4 requirement changes/);
  assert.match(prompt, /new task prompts must be 80–1500 characters/i);
  assert.match(prompt, /only include fields/);
  assert.match(prompt, /AFFECTED IMPLEMENTATION TASKS/);
  assert.match(prompt, /ALL EXISTING TASK IDENTIFIERS/);
  assert.match(prompt, /ALL ACTIVE REQUIREMENTS/);
  assert.match(prompt, /COMPLETE replacement array/);
  assert.match(prompt, /complete task catalog/);
  assert.match(prompt, /20–4000 characters/);
});

test("blueprint patches preserve every omitted field and merge architecture subfields", () => {
  const current = structuredClone(validBlueprint);
  const next = applyBlueprintPatch(current, {
    architecture: { style: "A modular monolith" },
    productSummary: "A product that helps independent teams coordinate customer work with reporting.",
  });
  assert.equal(next.architecture.style, "A modular monolith");
  assert.deepEqual(next.architecture.components, current.architecture.components);
  assert.deepEqual(next.architecture.stack, current.architecture.stack);
  assert.deepEqual(next.coreCapabilities, current.coreCapabilities);
  assert.deepEqual(next.securityAndPrivacy, current.securityAndPrivacy);
});

test("blueprint patch rejects invalid supplied fields", () => {
  assert.throws(() => applyBlueprintPatch(validBlueprint, { productSummary: "short" }));
});

test("valid generated payload passes provider and strict approval schemas", () => {
  assert.equal(changeCommitGenerationSchema.safeParse(validPayload).success, true);
  assert.equal(changeCommitSchema.safeParse(validPayload).success, true);
});

test("provider schema stays loose while strict approval validation enforces task bounds", () => {
  const candidate = structuredClone(validPayload);
  candidate.taskChanges[0].acceptanceCriteria = ["Only one criterion"];
  assert.equal(changeCommitGenerationSchema.safeParse(candidate).success, true);
  assert.equal(changeCommitSchema.safeParse(candidate).success, false);
  candidate.taskChanges[0].acceptanceCriteria = ["A".repeat(241), "Second criterion"];
  assert.equal(changeCommitGenerationSchema.safeParse(candidate).success, true);
  assert.equal(changeCommitSchema.safeParse(candidate).success, false);
  candidate.taskChanges[0].acceptanceCriteria = ["First criterion", "Second criterion"];
  candidate.taskChanges[0].prompt = "x".repeat(7001);
  assert.equal(changeCommitGenerationSchema.safeParse(candidate).success, true);
  assert.equal(changeCommitSchema.safeParse(candidate).success, false);
  candidate.taskChanges[0].prompt = "too short";
  assert.equal(changeCommitGenerationSchema.safeParse(candidate).success, true);
  assert.equal(changeCommitSchema.safeParse(candidate).success, false);
});

test("strict approval schema rejects oversized generated task prompts and change batches", () => {
  const oversized = structuredClone(validPayload);
  oversized.taskChanges[0].prompt = "x".repeat(7001);
  assert.equal(changeCommitSchema.safeParse(oversized).success, false);
  const tooMany = structuredClone(validPayload);
  tooMany.taskChanges = Array.from({ length: 5 }, (_, index) => ({ ...validTaskChange, key: `new-task-${index}` }));
  assert.equal(changeCommitSchema.safeParse(tooMany).success, false);
});


test("blueprint array patches are documented as complete replacements", () => {
  const prompt = buildChangeCommitPrompt({ request: "Change capabilities", blueprint: validBlueprint, impactPlan: {}, tasks: [], taskCatalog: [], requirements: [] });
  assert.match(prompt, /return the COMPLETE replacement array including every unchanged entry/);
  const updated = applyBlueprintPatch(validBlueprint, { coreCapabilities: [
    ...validBlueprint.coreCapabilities,
    { name: "Reporting", outcome: "Generate project reports.", priority: "Should" },
  ] });
  assert.equal(updated.coreCapabilities.length, 2);
  assert.equal(updated.coreCapabilities[0].name, "Work tracking");
});


test("task instruction updates accept roadmap-sized prompts while metadata-only updates preserve them", () => {
  const existingUpdate = {
    action: "update", taskKey: "task-one", title: "Update task", description: "A sufficiently detailed description.",
    priority: "Must", acceptanceCriteria: ["First criterion", "Second criterion"],
    verification: "Run the complete verification suite.", prompt: "x".repeat(7000),
  };
  assert.equal(changeCommitSchema.safeParse({ ...validPayload, taskChanges: [existingUpdate] }).success, true);
  assert.equal(changeCommitSchema.safeParse({ ...validPayload, taskChanges: [{ ...existingUpdate, prompt: undefined }] }).success, true);
  assert.equal(changeCommitGenerationSchema.safeParse({ ...validPayload, taskChanges: [{ ...existingUpdate, prompt: undefined }] }).success, true);
  const metadataOnly = applyTaskChangesToRoadmap({ roadmap: baseRoadmap, changes: [{
    action: "update", taskKey: "profile-page", title: "Build profile page", description: "Create the profile page.",
    priority: "Must", acceptanceCriteria: ["Profile renders.", "Profile can be edited."],
    verification: "Run profile tests.",
  }] });
  assert.equal(metadataOnly.tasks.find((task) => task.key === "profile-page").prompt, baseRoadmap.tasks.find((task) => task.key === "profile-page").prompt);
  const promptOnly = "Replace buffered response handling with streaming output while retaining existing authentication and error handling.";
  const promptOnlyResult = applyTaskChangesToRoadmap({ roadmap: baseRoadmap, changes: [{
    action: "update", taskKey: "profile-page", title: "Build profile page", description: "Create the profile page.",
    priority: "Should", acceptanceCriteria: ["Profile renders.", "Profile can be edited."],
    verification: "Run profile tests.", prompt: promptOnly,
  }] });
  assert.equal(promptOnlyResult.tasks.find((task) => task.key === "profile-page").prompt, promptOnly);

  const newTask = {
    action: "add", key: "task-two", phase: "Core build", title: "New task", description: "A sufficiently detailed description.",
    priority: "Must", acceptanceCriteria: ["First criterion", "Second criterion"],
    verification: "Run the complete verification suite.", prompt: "x".repeat(1501), dependsOn: [],
  };
  assert.equal(changeCommitSchema.safeParse({ ...validPayload, taskChanges: [newTask] }).success, false);
});

test("keeps superseded historical task keys for validation but excludes them from active generation context", () => {
  const result = partitionAffectedTaskKeys(
    ["setup-db", "old-billing", "profile-page"],
    new Map([["setup-db", "done"], ["old-billing", "superseded"], ["profile-page", "todo"]]),
  );
  assert.deepEqual(result, { active: ["setup-db", "profile-page"], superseded: ["old-billing"] });
});
