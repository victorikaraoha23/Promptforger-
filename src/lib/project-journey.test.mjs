import test from "node:test";
import assert from "node:assert/strict";
import { deriveProjectJourneyState } from "./project-journey.ts";

const projectId = "project-1";
const contextVersion = 3;

test("keeps an approved report visible while a follow-up consultation is in progress", () => {
  const state = deriveProjectJourneyState({
    projectId,
    contextVersion,
    turns: [
      { id: "turn-2", project_id: projectId, context_version: 3, status: "in_progress", turn_number: 2 },
      { id: "turn-1", project_id: projectId, context_version: 3, status: "ready_for_review", turn_number: 1 },
    ],
    blueprints: [{ project_id: projectId, context_version: 3, approved_at: "2026-12-26T10:00:00Z" }],
    analyses: [],
    tasks: [],
  });

  assert.deepEqual(state, {
    consultationStarted: true,
    hasConsultation: true,
    hasApprovedDirection: true,
    taskCount: 0,
  });
});

test("recognizes existing discovery and architecture approvals with tasks", () => {
  const state = deriveProjectJourneyState({
    projectId,
    contextVersion,
    turns: [],
    blueprints: [],
    analyses: [
      { project_id: projectId, context_version: 3, kind: "discovery", approved_at: "2026-12-26T10:00:00Z" },
      { project_id: projectId, context_version: 3, kind: "architecture", approved_at: "2026-12-26T11:00:00Z" },
    ],
    tasks: [
      { project_id: projectId, status: "pending" },
      { project_id: projectId, status: "completed" },
    ],
  });

  assert.deepEqual(state, {
    consultationStarted: true,
    hasConsultation: true,
    hasApprovedDirection: true,
    taskCount: 2,
  });
});

test("does not treat superseded tasks or stale context as current progress", () => {
  const state = deriveProjectJourneyState({
    projectId,
    contextVersion,
    turns: [{ id: "old", project_id: projectId, context_version: 2, status: "ready_for_review", turn_number: 9 }],
    blueprints: [{ project_id: projectId, context_version: 2, approved_at: "2026-12-26T10:00:00Z" }],
    analyses: [{ project_id: projectId, context_version: 2, kind: "architecture", approved_at: "2026-12-26T11:00:00Z" }],
    tasks: [{ project_id: projectId, status: "superseded" }],
  });

  assert.deepEqual(state, {
    consultationStarted: false,
    hasConsultation: false,
    hasApprovedDirection: false,
    taskCount: 0,
  });
});
