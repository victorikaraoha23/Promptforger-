export type ExportProject = { name: string; description: string };
export type ExportDiscovery = {
  projectSummary?: string;
  targetUsers?: Array<{ role: string; needs: string[] }>;
  coreWorkflows?: Array<{ name: string; description: string }>;
  clarificationQuestions?: Array<{ question: string; reason: string; priority: string }>;
  assumptions?: string[];
  constraints?: string[];
  risks?: Array<{ risk: string; mitigation: string }>;
};
export type ExportArchitecture = {
  overview?: string;
  architectureStyle?: string;
  recommendedStack?: Array<{ layer: string; choice: string; rationale: string }>;
  components?: Array<{ name: string; responsibility: string; boundaries: string[] }>;
  dataModel?: Array<{ entity: string; purpose: string; keyFields: string[] }>;
  integrations?: Array<{ name: string; purpose: string; failureMode: string }>;
  security?: string[];
  deployment?: string;
  tradeoffs?: Array<{ decision: string; rationale: string; alternative: string }>;
  openDecisions?: string[];
};
export type ExportRoadmap = { phases: Array<{ key: string; title: string; objective: string }> };
export type ExportTask = {
  id: string;
  task_key: string;
  phase: string;
  title: string;
  description: string;
  status: string;
  priority: string;
  acceptance_criteria: string[];
  verification: string;
  prompt: string;
};
export type ExportDependency = { task_id: string; depends_on_task_id: string };

type BuildProjectPlanInput = {
  project: ExportProject;
  discovery?: ExportDiscovery;
  discoveryAnswers?: Record<string, string>;
  architecture?: ExportArchitecture;
  roadmap?: ExportRoadmap;
  tasks: ExportTask[];
  dependencies: ExportDependency[];
  exportedAt?: Date;
};

export function buildProjectPlanMarkdown(input: BuildProjectPlanInput): string {
  const { project, discovery, architecture, roadmap, tasks, dependencies } = input;
  const lines: string[] = [
    `# ${heading(project.name)} — Implementation plan`,
    "",
    `_Exported ${(input.exportedAt ?? new Date()).toISOString()} from PromptForge._`,
    "",
    "> Task statuses are user-reported. PromptForge does not independently execute code or verify implementation results.",
    "",
    "## Project brief",
    "",
    project.description.trim() || "No project description supplied.",
    "",
  ];

  if (discovery) {
    lines.push("## Product discovery", "", discovery.projectSummary ?? "No summary recorded.", "");
    appendCollection(lines, "Target users", (discovery.targetUsers ?? []).map((user) => `**${user.role}** — ${user.needs.join("; ")}`));
    appendCollection(lines, "Core workflows", (discovery.coreWorkflows ?? []).map((workflow) => `**${workflow.name}** — ${workflow.description}`));
    appendCollection(lines, "Clarification questions", (discovery.clarificationQuestions ?? []).map((question, index) => {
      const answer = input.discoveryAnswers?.[String(index)];
      return `**${question.question}** (${question.priority})\n  - Why it matters: ${question.reason}${answer?.trim() ? `\n  - Answer: ${answer.trim()}` : "\n  - Answer: _Not provided_"}`;
    }));
    appendCollection(lines, "Assumptions", discovery.assumptions ?? []);
    appendCollection(lines, "Constraints", discovery.constraints ?? []);
    appendCollection(lines, "Risks and mitigations", (discovery.risks ?? []).map((risk) => `**${risk.risk}** — ${risk.mitigation}`));
  }

  if (architecture) {
    lines.push("## Approved architecture", "", architecture.overview ?? "No architecture overview recorded.", "");
    if (architecture.architectureStyle) lines.push(`**Architecture style:** ${architecture.architectureStyle}`, "");
    appendCollection(lines, "Recommended stack", (architecture.recommendedStack ?? []).map((item) => `**${item.layer}: ${item.choice}** — ${item.rationale}`));
    appendCollection(lines, "System components", (architecture.components ?? []).map((item) => `**${item.name}** — ${item.responsibility}. Boundaries: ${item.boundaries.join("; ")}`));
    appendCollection(lines, "Data model", (architecture.dataModel ?? []).map((item) => `**${item.entity}** — ${item.purpose}. Key fields: ${item.keyFields.join(", ")}`));
    appendCollection(lines, "Integrations", (architecture.integrations ?? []).map((item) => `**${item.name}** — ${item.purpose}. Failure mode: ${item.failureMode}`));
    appendCollection(lines, "Security", architecture.security ?? []);
    if (architecture.deployment) lines.push("### Deployment", "", architecture.deployment, "");
    appendCollection(lines, "Trade-offs", (architecture.tradeoffs ?? []).map((item) => `**${item.decision}** — ${item.rationale}. Alternative: ${item.alternative}`));
    appendCollection(lines, "Open decisions", architecture.openDecisions ?? []);
  }

  lines.push("## Implementation roadmap", "");
  const taskIdsById = new Map(tasks.map((task) => [task.id, task]));
  const dependenciesByTask = new Map<string, string[]>();
  for (const dependency of dependencies) {
    const prerequisite = taskIdsById.get(dependency.depends_on_task_id);
    if (prerequisite) dependenciesByTask.set(dependency.task_id, [...(dependenciesByTask.get(dependency.task_id) ?? []), prerequisite.title]);
  }
  const phases = roadmap?.phases?.length
    ? roadmap.phases
    : [...new Set(tasks.map((task) => task.phase))].map((title, index) => ({ key: String(index), title, objective: "" }));

  if (!tasks.length) {
    lines.push("_No implementation tasks have been generated yet._", "");
  }

  for (const [phaseIndex, phase] of phases.entries()) {
    const phaseTasks = tasks.filter((task) => task.phase === phase.title);
    lines.push(`### Phase ${phaseIndex + 1}: ${phase.title}`, "");
    if (phase.objective) lines.push(phase.objective, "");
    if (!phaseTasks.length) {
      lines.push("_No tasks in this phase._", "");
      continue;
    }
    for (const [taskIndex, task] of phaseTasks.entries()) {
      lines.push(`#### ${phaseIndex + 1}.${taskIndex + 1} ${heading(task.title)}`, "");
      lines.push(`- **Task key:** ${task.task_key}`, `- **Priority:** ${task.priority}`, `- **Status:** ${task.status.replaceAll("_", " ")} (user-reported)`);
      const prerequisites = dependenciesByTask.get(task.id) ?? [];
      lines.push(`- **Depends on:** ${prerequisites.length ? prerequisites.join(", ") : "None"}`, "", task.description, "");
      appendCollection(lines, "Acceptance criteria", task.acceptance_criteria);
      lines.push("**Verification**", "", task.verification || "No verification instructions recorded.", "");
      if (task.prompt.trim()) {
        const fence = codeFence(task.prompt);
        lines.push("**Coding prompt**", "", `${fence}text`, task.prompt.trim(), fence, "");
      }
    }
  }

  return lines.join("\n").trimEnd() + "\n";
}

function appendCollection(lines: string[], title: string, items: string[]): void {
  if (!items.length) return;
  lines.push(`### ${title}`, "");
  for (const item of items) lines.push(`- ${item}`);
  lines.push("");
}

function heading(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim() || "Untitled";
}

function codeFence(value: string): string {
  const runs = value.match(/`+/g) ?? [];
  const longest = runs.reduce((max, run) => Math.max(max, run.length), 2);
  return "`".repeat(longest + 1);
}
