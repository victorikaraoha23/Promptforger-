import test from "node:test";
import assert from "node:assert/strict";
import { buildBlueprintPlanningInputs } from "./blueprint-package.ts";

const proposal = {
  productSummary: "A lightweight product that helps small teams coordinate customer work.",
  targetUsers: [{ role: "Team member", need: "Understand and complete assigned work." }],
  coreCapabilities: [{ name: "Work tracking", outcome: "See and update the state of customer work.", priority: "Must" }],
  architecture: {
    style: "A modular web application",
    components: [{ name: "Web app", responsibility: "Provides the interface and application workflow." }, { name: "Database", responsibility: "Stores project records with owner-scoped access." }],
    stack: [{ layer: "Web", choice: "Next.js", reason: "Keeps the product in one maintainable application." }, { layer: "Database", choice: "PostgreSQL", reason: "Provides relational integrity for project data." }],
    dataModel: [{ entity: "Project", purpose: "Groups the team's work." }],
    integrations: [],
  },
  securityAndPrivacy: ["Enforce owner-scoped access on every project record."],
  risks: [{ risk: "Users may skip onboarding.", response: "Keep initial setup short and validate it with users." }],
  assumptions: ["The first release serves one small team."],
  openQuestions: [],
  deliveryApproach: [{ phase: "Foundation", outcome: "Set up the project and core data model." }, { phase: "Core workflow", outcome: "Deliver the main user journey." }],
  costAndComplexity: "Keep infrastructure simple and avoid paid services until required.",
};

test("approved blueprint maps to existing discovery, architecture and requirement formats", () => {
  const result = buildBlueprintPlanningInputs(proposal);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.discovery.requirements.length, 1);
  assert.equal(result.architecture.components.length, 2);
  assert.equal(result.requirements.length, 3);
  assert.ok(result.architecture.security.length >= 2);
});

test("open questions remain discovery decisions and are not converted into product requirements", () => {
  const result = buildBlueprintPlanningInputs({
    ...proposal,
    openQuestions: [{ question: "Which payment provider should be used?", whyItMatters: "This affects checkout integration and transaction handling.", blocking: false }],
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.discovery.clarificationQuestions.length, 1);
  assert.equal(result.requirements.length, 3);
  assert.equal(result.requirements.some((item) => item.title.includes("payment provider")), false);
});

test("incomplete architecture is rejected instead of inventing missing components", () => {
  const result = buildBlueprintPlanningInputs({ ...proposal, architecture: { ...proposal.architecture, components: [proposal.architecture.components[0]] } });
  assert.equal(result.ok, false);
});
