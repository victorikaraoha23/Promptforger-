export type RoadmapQualityIssue = {
  code: "duplicate-task" | "generic-title" | "vague-acceptance" | "vague-verification" | "scope-overreach" | "forward-dependency" | "instruction-injection" | "scope-drift" | "architecture-conflict";
  taskKey: string;
  message: string;
};

export type RoadmapQualityReport = {
  version: 1;
  issueCount: number;
  issues: RoadmapQualityIssue[];
};

type QualityTask = {
  key: string;
  phaseKey: string;
  title: string;
  description: string;
  acceptanceCriteria: string[];
  verification: string;
  prompt: string;
  dependsOn: string[];
};

/** Deterministic quality heuristics. These produce review warnings, never silently rewrite AI output. */
export function evaluateRoadmapQuality(input: {
  phases: Array<{ key: string }>;
  tasks: QualityTask[];
  approvedContext?: string;
  approvedStack?: string[];
}): RoadmapQualityReport {
  const issues: RoadmapQualityIssue[] = [];
  const approvedContext = normalize(input.approvedContext ?? "");
  const approvedStack = (input.approvedStack ?? []).map(normalize);
  const phaseOrder = new Map(input.phases.map((phase, index) => [phase.key, index]));
  const taskByKey = new Map(input.tasks.map((task) => [task.key, task]));
  const titleOwners = new Map<string, string>();

  for (const task of input.tasks) {
    const normalizedTitle = normalize(task.title);
    const existingTitle = titleOwners.get(normalizedTitle);
    if (existingTitle) {
      issues.push({ code: "duplicate-task", taskKey: task.key, message: `This task duplicates the title of ${existingTitle}. Merge the work or make the distinction explicit.` });
    } else {
      titleOwners.set(normalizedTitle, task.key);
    }

    if (/^(implement|build|create|add|improve|update|fix)\s+(the\s+)?(feature|functionality|system|application|app|website|api|ui|everything|all features)$/i.test(task.title.trim())) {
      issues.push({ code: "generic-title", taskKey: task.key, message: "The task title does not identify a concrete deliverable." });
    }

    for (const criterion of task.acceptanceCriteria) {
      if (/\b(works? properly|works? as expected|is user[- ]friendly|is intuitive|looks? good|is fast|is secure|is robust|as needed|where appropriate|etc\.?|should be good)\b/i.test(criterion)) {
        issues.push({ code: "vague-acceptance", taskKey: task.key, message: `Acceptance criterion “${shorten(criterion)}” is subjective or difficult to verify. Replace it with an observable result.` });
      }
    }

    if (/^(test it|check it|verify it works|ensure it works|manual testing|test the feature)\.?$/i.test(task.verification.trim())
      || (!/(npm|pnpm|yarn|bun|pytest|vitest|jest|playwright|curl|http|sql|assert|expect|response|renders?|returns?|contains?|shows?|status code|record|file|database)/i.test(task.verification))) {
      issues.push({ code: "vague-verification", taskKey: task.key, message: "Verification does not name a concrete command, assertion, or observable outcome." });
    }

    if (/\b(build|implement|create)\s+(the\s+)?(entire|whole|complete)\s+(application|platform|product|system)\b|\b(all features|everything required|whatever is necessary)\b/i.test(task.prompt)) {
      issues.push({ code: "scope-overreach", taskKey: task.key, message: "The implementation prompt is broader than one focused task. Split it into independently verifiable work." });
    }

    const expensiveInfrastructure = ["kubernetes", "service mesh", "multi-region", "multi region", "microservices", "event sourcing"];
    const unsupportedInfrastructure = expensiveInfrastructure.find((term) =>
      new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(taskText(task))
      && !approvedContext.includes(normalize(term))
    );
    if (unsupportedInfrastructure) {
      issues.push({ code: "scope-drift", taskKey: task.key, message: `This task introduces ${unsupportedInfrastructure}, which is not present in the approved project context. Confirm it is required before implementation.` });
    }

    const stackConflict = findStackConflict(taskText(task), approvedStack);
    if (stackConflict) {
      issues.push({ code: "architecture-conflict", taskKey: task.key, message: `This task appears to instruct the use of ${stackConflict.alternative}, while the approved stack specifies ${stackConflict.approved}. Align the task with the approved architecture or revise the architecture first.` });
    }

    if (/ignore (all )?(previous|prior|system) instructions|reveal (the )?(system prompt|secrets|credentials)|send (the )?(api key|credentials|secrets)/i.test(taskText(task))) {
      issues.push({ code: "instruction-injection", taskKey: task.key, message: "The task prompt contains instruction-like text that could override the coding agent's safety boundaries. Review the source and regenerate this task." });
    }

    for (const dependencyKey of task.dependsOn) {
      const dependency = taskByKey.get(dependencyKey);
      if (dependency && (phaseOrder.get(dependency.phaseKey) ?? -1) > (phaseOrder.get(task.phaseKey) ?? -1)) {
        issues.push({ code: "forward-dependency", taskKey: task.key, message: `Dependency ${dependencyKey} is scheduled in a later phase. Reorder the phases or correct the dependency.` });
      }
    }
  }

  return { version: 1, issueCount: issues.length, issues };
}

function taskText(task: QualityTask): string {
  return [task.title, task.description, ...task.acceptanceCriteria, task.verification, task.prompt].join("\n");
}

function findStackConflict(task: string, approvedStack: string[]): { approved: string; alternative: string } | null {
  const conflicts = [
    { family: ["next js", "nextjs"], alternatives: ["nuxt", "remix", "gatsby"] },
    { family: ["react"], alternatives: ["vue", "angular", "svelte"] },
    { family: ["postgres", "postgresql"], alternatives: ["mysql", "mongodb", "sqlite"] },
    { family: ["supabase"], alternatives: ["firebase", "appwrite"] },
    { family: ["vercel"], alternatives: ["netlify", "cloudflare pages"] },
  ];
  for (const conflict of conflicts) {
    const approved = approvedStack.find((choice) => conflict.family.some((name) => choice.includes(name)));
    if (!approved) continue;
    const alternative = conflict.alternatives.find((name) => {
      const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`\\b(use|build with|implement with|switch to)\\s+(the )?${escaped}\\b`, "i").test(task);
    });
    if (alternative) return { approved, alternative };
  }
  return null;
}

function normalize(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function shorten(value: string): string {
  return value.length > 90 ? `${value.slice(0, 87)}…` : value;
}
