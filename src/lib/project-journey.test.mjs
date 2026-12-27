import test from "node:test";
import assert from "node:assert/strict";
import { deriveProjectJourneyState, hasMatchingAnalysisSource } from "./project-journey.ts";

const projectId = "project-1";
const contextVersion = 3;

test("keeps an approved report visible while a follow-up consultation is in progress", () => {
  const state = deriveProjectJourneyState({
    projectId, contextVersion,
    turns: [
      { id: "turn-2", project_id: projectId, context_version: 3, status: "in_progress", turn_number: 2 },
      { id: "turn-1", project_id: projectId, context_version: 3, status: "ready_for_review", turn_number: 1 },
    ],
    blueprints: [{ project_id: projectId, context_version: 3, approved_at: "2026-12-26T10:00:00Z" }],
    analyses: [], tasks: [],
  });
  assert.deepEqual(state, { consultationStarted: true, hasConsultation: true, hasApprovedDirection: true, taskCount: 0 });
});

test("recognizes existing discovery and architecture approvals with tasks", () => {
  const state = deriveProjectJourneyState({
    projectId, contextVersion,
    turns: [], blueprints: [],
    analyses: [
      { project_id: projectId, context_version: 3, kind: "discovery", approved_at: "2026-12-26T10:00:00Z" },
      { project_id: projectId, context_version: 3, kind: "architecture", approved_at: "2026-12-26T11:00:00Z" },
    ],
    tasks: [{ project_id: projectId, status: "pending" }, { project_id: projectId, status: "completed" }],
  });
  assert.deepEqual(state, { consultationStarted: true, hasConsultation: true, hasApprovedDirection: true, taskCount: 2 });
});

test("does not treat superseded tasks or stale context as current progress", () => {
  const state = deriveProjectJourneyState({
    projectId, contextVersion,
    turns: [{ id: "old", project_id: projectId, context_version: 2, status: "ready_for_review", turn_number: 9 }],
    blueprints: [{ project_id: projectId, context_version: 2, approved_at: "2026-12-26T10:00:00Z" }],
    analyses: [{ project_id: projectId, context_version: 2, kind: "architecture", approved_at: "2026-12-26T11:00:00Z" }],
    tasks: [{ project_id: projectId, status: "superseded" }],
  });
  assert.deepEqual(state, { consultationStarted: false, hasConsultation: false, hasApprovedDirection: false, taskCount: 0 });
});

test("uses approved blueprint identity when analysis version counters have diverged", () => {
  assert.equal(hasMatchingAnalysisSource(
    { version: 7, source_version: 2, source_blueprint_id: "blueprint-4" },
    { version: 4, source_version: null, source_blueprint_id: "blueprint-4" },
  ), true);
  assert.equal(hasMatchingAnalysisSource(
    { version: 7, source_version: 2, source_blueprint_id: "blueprint-4" },
    { version: 4, source_version: null, source_blueprint_id: "blueprint-3" },
  ), false);
});

test("keeps numeric lineage for legacy analyses without blueprint ids", () => {
  assert.equal(hasMatchingAnalysisSource(
    { version: 3, source_version: 2 },
    { version: 2, source_version: null },
  ), true);
});
