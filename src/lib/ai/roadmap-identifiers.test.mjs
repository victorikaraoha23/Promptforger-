import test from "node:test";
import assert from "node:assert/strict";
import { normalizeRoadmapIdentifiers, roadmapModelSchema, roadmapProviderSchema, roadmapSchema } from "./schemas.ts";

const modelRoadmap = () => ({
  phases: [
    { key: "Phase_One: Foundation", title: "Foundation", objective: "Set up the application foundation." },
    { key: "Phase Two", title: "Core product", objective: "Implement the core user workflow." },
  ],
  tasks: [
    { key: "Create Project DB", phaseKey: "Phase_One: Foundation", title: "Create project database", description: "Create the project database schema and owner access policies.", priority: "Must", acceptanceCriteria: ["The schema exists.", "Owner access is enforced."], verification: "Run the database migration and policy tests.", dependsOn: [], prompt: "Create the database schema and owner access policies. Include migrations, tests, and verification instructions." },
    { key: "Create API!", phaseKey: "Phase_One: Foundation", title: "Create project API", description: "Implement the API for creating and retrieving project records.", priority: "Must", acceptanceCriteria: ["The API validates input.", "The API persists records."], verification: "Run the API integration tests.", dependsOn: ["Create Project DB"], prompt: "Implement the project API with validation, persistence, authorization, tests, and verification instructions." },
    { key: "Create API!", phaseKey: "Phase Two", title: "Build project interface", description: "Build the interface for viewing and editing project records.", priority: "Should", acceptanceCriteria: ["The interface loads projects.", "The interface saves changes."], verification: "Run the browser tests.", dependsOn: ["Create API!"], prompt: "Build the project interface and verify the create, read, and update workflows with accessible error states and clear user feedback." },
    { key: "🚀", phaseKey: "missing phase", title: "Verify complete workflow", description: "Verify the complete workflow from project creation through editing.", priority: "Should", acceptanceCriteria: ["The workflow completes.", "Errors are displayed."], verification: "Run the end-to-end browser workflow.", dependsOn: ["unknown task"], prompt: "Run and verify the complete project workflow, including expected error states and recovery instructions." },
  ],
});

test("model schema accepts provider-safe free-form identifiers", () => {
  assert.equal(roadmapModelSchema.safeParse(modelRoadmap()).success, true);
});

test("provider schema stays lightweight while local candidate limits remain strict", () => {
  const oversized = { ...modelRoadmap(), tasks: Array.from({ length: 41 }, (_, index) => ({
    ...modelRoadmap().tasks[index % 4],
    key: `task-${index + 1}`,
    phaseKey: "Phase_One: Foundation",
  })) };
  assert.equal(roadmapProviderSchema.safeParse(oversized).success, true);
  assert.equal(roadmapModelSchema.safeParse(oversized).success, false);
  const maximum = { ...oversized, tasks: oversized.tasks.slice(0, 40) };
  assert.equal(roadmapModelSchema.safeParse(maximum).success, true);
});

test("normalizes identifiers and repairs all internal references", () => {
  const normalized = normalizeRoadmapIdentifiers(modelRoadmap());
  assert.equal(roadmapSchema.safeParse(normalized).success, true);
  assert.deepEqual(normalized.phases.map((phase) => phase.key), ["phase-one-foundation", "phase-two"]);
  assert.deepEqual(normalized.tasks.map((task) => task.key), ["create-project-db", "create-api", "create-api-2", "task-4"]);
  assert.equal(normalized.tasks[1].phaseKey, "phase-one-foundation");
  assert.deepEqual(normalized.tasks[1].dependsOn, ["create-project-db"]);
  assert.equal(normalized.tasks[2].phaseKey, "phase-two");
  assert.deepEqual(normalized.tasks[2].dependsOn, ["create-api"]);
  assert.equal(normalized.tasks[3].phaseKey, "phase-one-foundation");
  assert.deepEqual(normalized.tasks[3].dependsOn, []);
});
