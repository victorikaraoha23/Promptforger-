import test from "node:test";
import assert from "node:assert/strict";
import { architectureSchema, discoverySchema, roadmapSchema } from "./schemas.ts";
import { createTestGeneration } from "./test-fixtures.ts";
import { buildRoadmapTaskPayload } from "./roadmap-payload.ts";
import { evaluateRoadmapQuality } from "./roadmap-quality.ts";

test("deterministic generation fixtures satisfy all stage schemas", () => {
  assert.equal(discoverySchema.safeParse(createTestGeneration("discovery").content).success, true);
  assert.equal(architectureSchema.safeParse(createTestGeneration("architecture").content).success, true);
  assert.equal(roadmapSchema.safeParse(createTestGeneration("roadmap").content).success, true);
});

test("deterministic roadmap produces valid tasks and an acyclic dependency chain", () => {
  const prepared = buildRoadmapTaskPayload({
    roadmap: roadmapSchema.parse(createTestGeneration("roadmap").content),
    project: { name: "Fixture project", description: "A deterministic workflow test." },
    discovery: discoverySchema.parse(createTestGeneration("discovery").content),
    architecture: architectureSchema.parse(createTestGeneration("architecture").content),
  });
  assert.equal(prepared.ok, true);
  if (!prepared.ok) return;
  assert.equal(prepared.tasks.length, 4);
  assert.deepEqual(prepared.tasks.map((task) => task.dependsOn.length), [0, 1, 1, 1]);
  assert.ok(prepared.tasks.every((task) => task.prompt.length > 80));
});


test("deterministic roadmap fixture passes the roadmap quality gate", () => {
  const roadmap = roadmapSchema.parse(createTestGeneration("roadmap").content);
  const report = evaluateRoadmapQuality({
    phases: roadmap.phases,
    tasks: roadmap.tasks,
    approvedContext: "Modular monolith using Next.js, TypeScript and Supabase.",
    approvedStack: ["Next.js", "TypeScript", "Supabase"],
  });
  assert.deepEqual(report, { version: 1, issueCount: 0, issues: [] });
});
