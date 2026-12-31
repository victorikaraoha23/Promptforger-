import { z } from "zod";

export const requirementCategorySchema = z.enum(["Functional", "Non-functional", "Constraint", "Assumption", "Open question"]);
export const prioritySchema = z.enum(["Must", "Should", "Could"]);

export const discoverySchema = z.object({
  projectSummary: z.string().min(20).max(2400),
  targetUsers: z.array(z.object({ role: z.string().min(2).max(120), needs: z.array(z.string().min(2).max(240)).min(1).max(6) })).max(8),
  coreWorkflows: z.array(z.object({ name: z.string().min(2).max(140), description: z.string().min(8).max(500) })).max(10),
  requirements: z.array(z.object({
    title: z.string().min(3).max(180),
    description: z.string().min(8).max(1200),
    category: requirementCategorySchema,
    priority: prioritySchema,
    acceptanceCriteria: z.array(z.string().min(3).max(240)).min(1).max(8),
  })).max(24),
  clarificationQuestions: z.array(z.object({ question: z.string().min(8).max(500), reason: z.string().min(8).max(400), priority: z.enum(["High", "Medium", "Low"]) })).max(12),
  assumptions: z.array(z.string().min(4).max(400)).max(12),
  constraints: z.array(z.string().min(4).max(400)).max(12),
  risks: z.array(z.object({ risk: z.string().min(4).max(300), mitigation: z.string().min(4).max(400) })).max(10),
});

export const architectureSchema = z.object({
  overview: z.string().min(30).max(4000),
  architectureStyle: z.string().min(3).max(160),
  components: z.array(z.object({ name: z.string().min(2).max(120), responsibility: z.string().min(8).max(500), boundaries: z.array(z.string().min(3).max(200)).max(6) })).min(2).max(12),
  recommendedStack: z.array(z.object({ layer: z.string().min(2).max(100), choice: z.string().min(2).max(120), rationale: z.string().min(8).max(500) })).min(2).max(12),
  dataModel: z.array(z.object({ entity: z.string().min(2).max(100), purpose: z.string().min(8).max(400), keyFields: z.array(z.string().min(2).max(100)).max(10) })).max(12),
  integrations: z.array(z.object({ name: z.string().min(2).max(120), purpose: z.string().min(8).max(300), failureMode: z.string().min(8).max(300) })).max(10),
  security: z.array(z.string().min(8).max(400)).min(2).max(12),
  deployment: z.string().min(8).max(1000),
  tradeoffs: z.array(z.object({ decision: z.string().min(3).max(200), rationale: z.string().min(8).max(500), alternative: z.string().min(3).max(300) })).max(10),
  openDecisions: z.array(z.string().min(8).max(400)).max(10),
});

const roadmapFields = {
  phases: z.array(z.object({ key: z.string().min(1).max(80), title: z.string().min(3).max(120), objective: z.string().min(8).max(500) })).min(2).max(8),
  tasks: z.array(z.object({
    key: z.string().min(1).max(80),
    phaseKey: z.string().min(1).max(80),
    title: z.string().min(3).max(160),
    description: z.string().min(8).max(800),
    priority: prioritySchema,
    acceptanceCriteria: z.array(z.string().min(3).max(240)).min(2).max(8),
    verification: z.string().min(8).max(800),
    dependsOn: z.array(z.string().min(1).max(80)).max(8),
    prompt: z.string().min(80).max(7000),
  })).min(4).max(40),
};

// Keep the provider-facing schema structurally simple. AI Gateway constrained
// decoding can reject nested string bounds as having too many possible states.
// The candidate and persisted schemas below still enforce every local limit.
export const roadmapProviderSchema = z.object({
  phases: z.array(z.object({ key: z.string(), title: z.string(), objective: z.string() })),
  tasks: z.array(z.object({
    key: z.string(), phaseKey: z.string(), title: z.string(), description: z.string(),
    priority: prioritySchema, acceptanceCriteria: z.array(z.string()), verification: z.string(),
    dependsOn: z.array(z.string()), prompt: z.string(),
  })),
});

// Validate the provider's loose candidate locally before normalizing identifiers.
// This keeps length and count constraints out of constrained decoding.
export const roadmapModelSchema = z.object({ ...roadmapFields, tasks: roadmapFields.tasks.max(40) });

// Persisted roadmaps always use strict, normalized kebab-case identifiers.
export const roadmapSchema = z.object({
  phases: z.array(z.object({ key: z.string().regex(/^[a-z0-9-]{2,40}$/), title: z.string().min(3).max(120), objective: z.string().min(8).max(500) })).min(2).max(8),
  tasks: z.array(z.object({
    key: z.string().regex(/^[a-z0-9-]{2,40}$/),
    phaseKey: z.string().regex(/^[a-z0-9-]{2,40}$/),
    title: z.string().min(3).max(160),
    description: z.string().min(8).max(800),
    priority: prioritySchema,
    acceptanceCriteria: z.array(z.string().min(3).max(240)).min(2).max(8),
    verification: z.string().min(8).max(800),
    dependsOn: z.array(z.string().regex(/^[a-z0-9-]{2,40}$/)).max(8),
    prompt: z.string().min(80).max(7000),
  })).min(4).max(40),
});

export function normalizeRoadmapIdentifiers(input: RoadmapModelOutput): RoadmapOutput {
  const slug = (value: string, fallback: string) => {
    const normalized = value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
      .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/g, "");
    return normalized.length >= 2 ? normalized : fallback;
  };
  const unique = (base: string, used: Set<string>) => {
    let candidate = base;
    let suffix = 2;
    while (used.has(candidate)) {
      const tail = `-${suffix++}`;
      candidate = `${base.slice(0, 40 - tail.length).replace(/-+$/g, "")}${tail}`;
    }
    used.add(candidate);
    return candidate;
  };
  const usedPhases = new Set<string>();
  const phaseAliases = new Map<string, string>();
  const phases = input.phases.map((phase, index) => {
    const key = unique(slug(phase.key, `phase-${index + 1}`), usedPhases);
    if (!phaseAliases.has(phase.key)) phaseAliases.set(phase.key, key);
    return { ...phase, key };
  });
  const usedTasks = new Set<string>();
  const taskAliases = new Map<string, string>();
  const tasks = input.tasks.map((task, index) => {
    const key = unique(slug(task.key, `task-${index + 1}`), usedTasks);
    if (!taskAliases.has(task.key)) taskAliases.set(task.key, key);
    return { ...task, key };
  });
  const firstPhase = phases[0]?.key ?? "phase-1";
  const normalizedTasks = tasks.map((task, index) => {
    const source = input.tasks[index];
    const phaseKey = phaseAliases.get(source.phaseKey) ?? firstPhase;
    const dependsOn = [...new Set(source.dependsOn.map((dependency) => taskAliases.get(dependency))
      .filter((dependency): dependency is string => Boolean(dependency) && dependency !== task.key))].slice(0, 8);
    return { ...task, phaseKey, dependsOn };
  });
  return roadmapSchema.parse({ phases, tasks: normalizedTasks });
}

export type DiscoveryOutput = z.infer<typeof discoverySchema>;
export type ArchitectureOutput = z.infer<typeof architectureSchema>;
export type RoadmapModelOutput = z.infer<typeof roadmapModelSchema>;
export type RoadmapOutput = z.infer<typeof roadmapSchema>;
