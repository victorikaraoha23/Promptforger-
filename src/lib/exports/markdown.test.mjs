import assert from "node:assert/strict";
import test from "node:test";
import { buildProjectPlanMarkdown } from "./markdown.ts";

test("exports project context, roadmap tasks, dependencies and coding prompts", () => {
  const markdown = buildProjectPlanMarkdown({
    project: { name: "Launch plan", description: "Build a small product." },
    discovery: { projectSummary: "A focused project.", assumptions: ["Solo builder"], clarificationQuestions: [{ question: "What should the first release include?", reason: "This controls scope.", priority: "High" }] },
    discoveryAnswers: { "0": "Keep the first release small." },
    architecture: { overview: "A modular monolith.", recommendedStack: [{ layer: "Web", choice: "Next.js", rationale: "One deployable app." }] },
    roadmap: { phases: [{ key: "foundation", title: "Foundation", objective: "Establish the baseline." }] },
    tasks: [
      { id: "a", task_key: "setup", phase: "Foundation", title: "Set up app", description: "Create the app shell.", status: "completed", priority: "Must", acceptance_criteria: ["Build passes"], verification: "Run npm run build", prompt: "Create app shell." },
      { id: "b", task_key: "auth", phase: "Foundation", title: "Add auth", description: "Protect the app.", status: "ready", priority: "Must", acceptance_criteria: ["Unauthenticated users are redirected"], verification: "Run auth tests", prompt: "Implement auth using ```ts\nexport {}\n```." },
    ],
    dependencies: [{ task_id: "b", depends_on_task_id: "a" }],
    exportedAt: new Date("2026-12-25T00:00:00.000Z"),
  });

  assert.match(markdown, /# Launch plan — Implementation plan/);
  assert.match(markdown, /Keep the first release small/);
  assert.match(markdown, /Depends on:\*\* Set up app/);
  assert.match(markdown, /Build passes/);
  assert.match(markdown, /Create app shell/);
  assert.match(markdown, /````text/);
});

test("exports a useful document when no roadmap exists", () => {
  const markdown = buildProjectPlanMarkdown({
    project: { name: "New project", description: "" },
    tasks: [],
    dependencies: [],
    exportedAt: new Date("2026-12-25T00:00:00.000Z"),
  });
  assert.match(markdown, /No project description supplied/);
  assert.match(markdown, /No implementation tasks have been generated yet/);
});
