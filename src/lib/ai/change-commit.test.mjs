import test from "node:test";
import assert from "node:assert/strict";
import { applyTaskChangesToRoadmap, buildChangeCommitPrompt } from "./change-commit.ts";

const baseRoadmap = {
  phases: [{ key: "foundation", title: "Foundation", objective: "Establish the project foundation." }, { key: "core", title: "Core workflow", objective: "Build the core workflow." }],
  tasks: [
    { key: "setup-db", phaseKey: "foundation", title: "Set up database", description: "Create the project database schema.", priority: "Must", acceptanceCriteria: ["Schema exists and is validated.", "Ownership is enforced."], verification: "Run schema and RLS tests.", prompt: "A sufficiently detailed implementation prompt for the database schema and ownership checks.", dependsOn: [] },
    { key: "auth-flow", phaseKey: "core", title: "Build auth flow", description: "Implement the user authentication flow.", priority: "Must", acceptanceCriteria: ["Users can sign in.", "Sessions are secure."], verification: "Run authentication tests.", prompt: "A sufficiently detailed implementation prompt for the authentication workflow and secure sessions.", dependsOn: ["setup-db"] },
    { key: "profile-page", phaseKey: "core", title: "Build profile page", description: "Create the profile page.", priority: "Should", acceptanceCriteria: ["Profile renders.", "Profile can be edited."], verification: "Run profile tests.", prompt: "A sufficiently detailed implementation prompt for the profile page and edit workflow.", dependsOn: ["auth-flow"] },
    { key: "billing-page", phaseKey: "core", title: "Build billing page", description: "Create the billing page.", priority: "Should", acceptanceCriteria: ["Billing page renders.", "Access is protected."], verification: "Run billing tests.", prompt: "A sufficiently detailed implementation prompt for the billing page and protected access.", dependsOn: ["auth-flow"] },
  ],
};

test("applies scoped task updates, additions and superseding to the roadmap", () => {
  const result = applyTaskChangesToRoadmap({ roadmap: baseRoadmap, changes: [
    { action: "update", taskKey: "profile-page", title: "Build public profile", description: "Create a public profile page.", priority: "Must", acceptanceCriteria: ["Public profile renders.", "Private fields remain hidden."], verification: "Test profile privacy and rendering.", prompt: "Implement the public profile page with privacy-safe field selection, responsive layout, and route-level access tests." },
    { action: "supersede", taskKey: "billing-page", reason: "Billing is removed from the approved first release." },
    { action: "add", key: "reporting-page", phase: "Core workflow", title: "Build reporting page", description: "Create the customer reporting page.", priority: "Should", acceptanceCriteria: ["Reports load.", "Access is scoped to the account."], verification: "Test report data access.", prompt: "Implement a self-contained customer reporting page with account-scoped queries and tests for cross-account access.", dependsOn: ["auth-flow"] },
  ] });
  assert.equal(result.tasks.length, 4);
  assert.equal(result.tasks.find((task) => task.key === "profile-page").title, "Build public profile");
  assert.equal(result.tasks.some((task) => task.key === "billing-page"), false);
  assert.equal(result.tasks.find((task) => task.key === "reporting-page").dependsOn[0], "auth-flow");
  assert.equal(result.phases.length, 2);
});

test("adds a new phase only when a changed task needs one", () => {
  const result = applyTaskChangesToRoadmap({ roadmap: baseRoadmap, changes: [
    { action: "add", key: "analytics-export", phase: "Analytics", title: "Export analytics", description: "Export the account analytics data.", priority: "Could", acceptanceCriteria: ["CSV export works.", "Only account data is included."], verification: "Test export data boundaries.", prompt: "Implement a CSV analytics export with account-scoped data and tests for data isolation.", dependsOn: ["auth-flow"] },
  ] });
  assert.equal(result.phases.length, 3);
  assert.equal(result.tasks.find((task) => task.key === "analytics-export").phaseKey, "analytics");
});

test("change commit prompt protects completed and in-progress work", () => {
  const prompt = buildChangeCommitPrompt({ request: "Add reports", blueprint: {}, impactPlan: {}, tasks: [], requirements: [] });
  assert.match(prompt, /completed or in_progress are immutable/);
  assert.match(prompt, /Never delete implementation history/);
  assert.match(prompt, /minimal changes/);
});
