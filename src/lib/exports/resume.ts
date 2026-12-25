import { redactSensitiveText } from "../security/redact.ts";

export type ResumeTask = {
  id: string;
  task_key: string;
  phase: string;
  title: string;
  description: string;
  status: string;
  priority: string;
  blocker?: string | null;
  notes?: string | null;
  evidence?: string | null;
};
export type ResumeDependency = { task_id: string; depends_on_task_id: string };
export type ResumeActivity = { summary: string; created_at: string };
export type ResumeInput = {
  project: { name: string; phase?: string; progress?: number };
  discovery?: { projectSummary?: string };
  architecture?: {
    architectureStyle?: string;
    overview?: string;
    recommendedStack?: Array<{ layer: string; choice: string }>;
  };
  tasks: ResumeTask[];
  dependencies: ResumeDependency[];
  activity: ResumeActivity[];
  exportedAt?: Date;
};

export function buildProjectResumeMarkdown(input: ResumeInput): string {
  const { project, discovery, architecture, tasks, dependencies, activity } = input;
  const taskById = new Map(tasks.map((task) => [task.id, task]));
  const prerequisitesByTask = new Map<string, ResumeTask[]>();
  for (const dependency of dependencies) {
    const prerequisite = taskById.get(dependency.depends_on_task_id);
    if (prerequisite) prerequisitesByTask.set(dependency.task_id, [...(prerequisitesByTask.get(dependency.task_id) ?? []), prerequisite]);
  }

  const completed = tasks.filter((task) => task.status === "completed");
  const inProgress = tasks.filter((task) => task.status === "in_progress");
  const blocked = tasks.filter((task) => task.status === "blocked");
  const ready = tasks.filter((task) => task.status === "ready" && (prerequisitesByTask.get(task.id) ?? []).every((task) => task.status === "completed"));
  const nextTasks = ready.slice(0, 5);
  const safe = (value: string) => redactSensitiveText(value);
  const lines = [
    `# Resume project: ${safe(project.name)}`,
    "",
    `_Prepared ${(input.exportedAt ?? new Date()).toISOString()} by PromptForge._`,
    "",
    "> Task states and verification evidence are user-reported. This handoff does not claim that code or tests were independently verified.",
    "",
    "## Current position",
    "",
    `- **Project phase:** ${safe(project.phase || "Not set")}`,
    `- **Progress:** ${tasks.length ? Math.round(completed.length / tasks.length * 100) : 0}% (${completed.length}/${tasks.length} tasks marked complete)`,
    `- **In progress:** ${inProgress.length}`,
    `- **Blocked:** ${blocked.length}`,
    `- **Ready:** ${ready.length}`,
    "",
  ];

  if (discovery?.projectSummary) lines.push("## Product summary", "", safe(discovery.projectSummary), "");
  if (architecture) {
    lines.push("## Approved technical direction", "");
    if (architecture.architectureStyle) lines.push(`- **Style:** ${safe(architecture.architectureStyle)}`);
    for (const item of architecture.recommendedStack ?? []) lines.push(`- **${safe(item.layer)}:** ${safe(item.choice)}`);
    if (architecture.overview) lines.push("", safe(architecture.overview));
    lines.push("");
  }

  lines.push("## Immediate next steps", "");
  if (nextTasks.length) {
    for (const task of nextTasks) {
      const prereqs = prerequisitesByTask.get(task.id) ?? [];
      lines.push(`- **${safe(task.title)}** (${safe(task.task_key)}, ${safe(task.priority)}) — ${safe(task.description)}`);
      if (prereqs.length) lines.push(`  - Prerequisites completed: ${prereqs.map((item) => safe(item.title)).join(", ")}`);
    }
  } else if (inProgress.length) {
    lines.push("No unstarted task is marked ready. Continue the in-progress work:", "");
    for (const task of inProgress) lines.push(`- **${safe(task.title)}** — ${safe(task.description)}`);
  } else {
    lines.push("No task is currently marked ready. Review blocked tasks and prerequisite statuses.");
  }
  lines.push("");

  if (blocked.length) {
    lines.push("## Blockers", "");
    for (const task of blocked) {
      lines.push(`- **${safe(task.title)}:** ${safe(task.blocker?.trim() || "No blocker details recorded.")}`);
    }
    lines.push("");
  }

  const activeNotes = tasks.filter((task) => task.status !== "completed" && (task.notes?.trim() || task.evidence?.trim()));
  if (activeNotes.length) {
    lines.push("## Active work notes and evidence", "");
    for (const task of activeNotes) {
      lines.push(`### ${safe(task.title)}`, "");
      if (task.notes?.trim()) lines.push(`**Notes:** ${safe(task.notes.trim())}`, "");
      if (task.evidence?.trim()) lines.push(`**Reported verification evidence:** ${safe(task.evidence.trim())}`, "");
    }
  }

  if (activity.length) {
    lines.push("## Recent activity", "");
    for (const item of activity.slice(0, 5)) lines.push(`- ${safe(item.summary)} — ${item.created_at}`);
    lines.push("");
  }

  lines.push("## Handoff instructions", "", "Continue from the immediate next steps. Preserve the approved technical direction, inspect the existing code before editing, and update task status only after reporting actual implementation and verification evidence.");
  return lines.join("\n").trimEnd() + "\n";
}
