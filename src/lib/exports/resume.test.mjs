import assert from "node:assert/strict";
import test from "node:test";
import { buildProjectResumeMarkdown } from "./resume.ts";

test("summarizes project position and only surfaces tasks whose prerequisites are complete", () => {
  const markdown = buildProjectResumeMarkdown({
    project: { name: "PromptForge", phase: "Implementation", progress: 50 },
    discovery: { projectSummary: "A planning workspace for AI-assisted software development." },
    architecture: { architectureStyle: "Modular monolith", recommendedStack: [{ layer: "Web", choice: "Next.js" }] },
    tasks: [
      { id: "a", task_key: "base", phase: "Foundation", title: "Finish foundation", description: "Complete the foundation.", status: "completed", priority: "Must" },
      { id: "b", task_key: "auth", phase: "Foundation", title: "Add authentication", description: "Implement sign in.", status: "ready", priority: "Must" },
      { id: "c", task_key: "billing", phase: "Billing", title: "Add billing", description: "Implement billing.", status: "ready", priority: "Should" },
      { id: "d", task_key: "payments", phase: "Billing", title: "Add payments", description: "Implement payments.", status: "blocked", priority: "Could", blocker: "Waiting for provider decision. Temporary token sk_12345678901234567890." },
    ],
    dependencies: [
      { task_id: "b", depends_on_task_id: "a" },
      { task_id: "c", depends_on_task_id: "d" },
    ],
    activity: [{ summary: "Architecture approved", created_at: "2026-12-25T09:00:00Z" }],
    exportedAt: new Date("2026-12-25T00:00:00.000Z"),
  });

  assert.match(markdown, /Resume project: PromptForge/);
  assert.match(markdown, /25% \(1\/4 tasks marked complete\)/);
  assert.match(markdown, /Add authentication/);
  assert.doesNotMatch(markdown, /Add billing/);
  assert.match(markdown, /Waiting for provider decision/);
  assert.match(markdown, /\[REDACTED TOKEN\]/);
  assert.doesNotMatch(markdown, /sk_12345678901234567890/);
  assert.match(markdown, /Architecture approved/);
  assert.match(markdown, /user-reported/);
});

test("provides a useful handoff for an empty project", () => {
  const markdown = buildProjectResumeMarkdown({
    project: { name: "New project" },
    tasks: [],
    dependencies: [],
    activity: [],
    exportedAt: new Date("2026-12-25T00:00:00.000Z"),
  });
  assert.match(markdown, /No task is currently marked ready/);
  assert.match(markdown, /0% \(0\/0 tasks marked complete\)/);
});
