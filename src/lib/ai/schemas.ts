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

export type DiscoveryOutput = z.infer<typeof discoverySchema>;
export type ArchitectureOutput = z.infer<typeof architectureSchema>;
export type RoadmapOutput = z.infer<typeof roadmapSchema>;
