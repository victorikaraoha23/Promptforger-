import test from "node:test";
import assert from "node:assert/strict";
import { buildRoadmapTaskPayload } from "./roadmap-payload.ts";

const base = () => ({
  phases: [
    { key: "foundation", title: "Foundation", objective: "Set up the application foundation." },
    { key: "product", title: "Core product", objective: "Implement the core user workflow." },
  ],
  tasks: [
    { key: "repo-setup", phaseKey: "foundation", title: "Set up repository", description: "Create the application repository and baseline configuration.", priority: "Must", acceptanceCriteria: ["A repository exists.", "Checks run in CI."], verification: "Run npm test and inspect CI.", dependsOn: [], prompt: "Implement repository setup with the agreed stack and verify the result." },
    { key: "database", phaseKey: "foundation", title: "Set up database", description: "Create the required database schema and access policies.", priority: "Must", acceptanceCriteria: ["Schema is applied.", "Access is isolated."], verification: "Run database policy tests.", dependsOn: ["repo-setup"], prompt: "Implement the schema and access policies with tests." },
    { key: "api", phaseKey: "product", title: "Build API", description: "Implement the application API for the main workflow.", priority: "Must", acceptanceCriteria: ["API validates input.", "API persists records."], verification: "Run API integration tests.", dependsOn: ["database"], prompt: "Build the API and verify persistence and validation." },
    { key: "ui", phaseKey: "product", title: "Connect interface", description: "Connect the user interface to the real API.", priority: "Should", acceptanceCriteria: ["UI loads saved data.", "Errors are visible."], verification: "Run browser tests.", dependsOn: ["api"], prompt: "Connect the interface to the API and test the complete flow." },
  ],
});

test("builds self-contained tasks and resolves phase names and prerequisites", () => {
  const result = buildRoadmapTaskPayload({
    roadmap: base(),
    project: { name: "PromptForge", description: "A planning workspace." },
    discovery: { projectSummary: "A product planning workspace for a solo developer." },
  });
  assert.equal(result.ok, true);
  assert.equal(result.tasks[0].phase, "Foundation");
  assert.equal(result.tasks[2].dependsOn[0], "database");
  assert.match(result.tasks[2].prompt, /\*\*Project:\*\* PromptForge/);
  assert.match(result.tasks[2].prompt, /Set up database/);
});

test("rejects duplicate task keys and unknown dependencies", () => {
  const duplicate = base();
  duplicate.tasks[1].key = duplicate.tasks[0].key;
  assert.equal(buildRoadmapTaskPayload({ roadmap: duplicate, project: { name: "X", description: "Y" } }).ok, false);

  const missing = base();
  missing.tasks[2].dependsOn = ["does-not-exist"];
  assert.match(buildRoadmapTaskPayload({ roadmap: missing, project: { name: "X", description: "Y" } }).error, /invalid dependency/i);
});

test("rejects dependency cycles and invalid phase references", () => {
  const cycle = base();
  cycle.tasks[0].dependsOn = ["ui"];
  assert.match(buildRoadmapTaskPayload({ roadmap: cycle, project: { name: "X", description: "Y" } }).error, /cycle/i);

  const phase = base();
  phase.tasks[0].phaseKey = "missing";
  assert.match(buildRoadmapTaskPayload({ roadmap: phase, project: { name: "X", description: "Y" } }).error, /phase reference/i);
});
