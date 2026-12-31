import type { ArchitectureOutput, DiscoveryOutput, RoadmapOutput } from "./schemas";
import { buildAtomicTaskPrompt } from "./task-prompt.ts";
import { redactSensitiveText } from "../security/redact.ts";

export type RoadmapTaskPayload = {
  key: string;
  phase: string;
  title: string;
  description: string;
  priority: "Must" | "Should" | "Could";
  acceptanceCriteria: string[];
  verification: string;
  prompt: string;
  dependsOn: string[];
};

export function buildRoadmapTaskPayload(input: {
  roadmap: RoadmapOutput;
  project: { name: string; description: string };
  discovery?: DiscoveryOutput;
  architecture?: ArchitectureOutput;
  sourceBlueprintVersion?: number;
}): { ok: true; tasks: RoadmapTaskPayload[] } | { ok: false; error: string } {
  const { phases, tasks } = input.roadmap;
  const phaseKeys = new Set(phases.map((phase) => phase.key));
  if (phaseKeys.size !== phases.length) return { ok: false, error: "The generated roadmap contains duplicate phase keys. Retry generation." };
  const taskKeys = new Set<string>();
  for (const task of tasks) {
    if (taskKeys.has(task.key) || !phaseKeys.has(task.phaseKey)) return { ok: false, error: "The generated roadmap contains duplicate task keys or an invalid phase reference. Retry generation." };
    taskKeys.add(task.key);
    if (task.dependsOn.includes(task.key) || task.dependsOn.some((key) => !tasks.some((candidate) => candidate.key === key))) return { ok: false, error: "The generated roadmap contains an invalid dependency. Retry generation." };
  }
  if (hasDependencyCycle(tasks)) return { ok: false, error: "The generated roadmap contains a dependency cycle. Retry generation." };

  const phaseByKey = new Map(phases.map((phase) => [phase.key, phase.title]));
  const taskByKey = new Map(tasks.map((task) => [task.key, task]));
  return {
    ok: true,
    tasks: tasks.map((task) => ({
      key: task.key,
      phase: phaseByKey.get(task.phaseKey) ?? "Foundation",
      title: task.title,
      description: task.description,
      priority: task.priority,
      acceptanceCriteria: task.acceptanceCriteria,
      verification: task.verification,
      prompt: redactSensitiveText(buildAtomicTaskPrompt({
        projectName: input.project.name,
        projectDescription: input.project.description,
        discoverySummary: input.discovery?.projectSummary,
        sourceBlueprintVersion: input.sourceBlueprintVersion,
        architecture: input.architecture,
        task: {
          key: task.key, title: task.title, description: task.description, priority: task.priority,
          acceptanceCriteria: task.acceptanceCriteria, verification: task.verification, prompt: task.prompt,
        },
        prerequisites: task.dependsOn.map((key) => taskByKey.get(key)!.title),
      })),
      dependsOn: task.dependsOn,
    })),
  };
}

function hasDependencyCycle(tasks: RoadmapOutput["tasks"]): boolean {
  const graph = new Map(tasks.map((task) => [task.key, task.dependsOn]));
  const visiting = new Set<string>();
  const visited = new Set<string>();
  function visit(key: string): boolean {
    if (visiting.has(key)) return true;
    if (visited.has(key)) return false;
    visiting.add(key);
    for (const dependency of graph.get(key) ?? []) if (visit(dependency)) return true;
    visiting.delete(key);
    visited.add(key);
    return false;
  }
  return tasks.some((task) => visit(task.key));
}
