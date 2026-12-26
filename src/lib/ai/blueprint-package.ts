import type { ConsultationProposal } from "./consultation";
import type { ArchitectureOutput, DiscoveryOutput } from "./schemas";

export function buildBlueprintPlanningInputs(proposal: ConsultationProposal): {
  ok: true;
  discovery: DiscoveryOutput;
  architecture: ArchitectureOutput;
  requirements: Array<{ title: string; description: string; category: string; priority: string; acceptance_criteria: string }>;
} | { ok: false; error: string } {
  if (proposal.architecture.components.length < 2 || proposal.architecture.stack.length < 2) {
    return { ok: false, error: "The approved blueprint needs at least two architecture components and two technology choices before a build package can be generated. Refine the architecture in Consultation first." };
  }

  const requirements = proposal.coreCapabilities.map((item) => ({
    title: item.name,
    description: item.outcome,
    category: "Functional",
    priority: item.priority,
    acceptance_criteria: `The user can complete the ${item.name.toLowerCase()} workflow and verify this outcome: ${item.outcome}`,
  }));
  for (const item of proposal.securityAndPrivacy) requirements.push({
    title: `Security: ${item.slice(0, 140)}`,
    description: item,
    category: "Non-functional",
    priority: "Must",
    acceptance_criteria: `The implementation enforces and verifies this security requirement: ${item}`,
  });
  for (const item of proposal.assumptions) requirements.push({
    title: `Assumption: ${item.slice(0, 140)}`,
    description: item,
    category: "Assumption",
    priority: "Should",
    acceptance_criteria: `The implementation does not contradict this working assumption: ${item}`,
  });

  const discovery: DiscoveryOutput = {
    projectSummary: proposal.productSummary,
    targetUsers: proposal.targetUsers.map((item) => ({ role: item.role, needs: [item.need] })),
    coreWorkflows: proposal.coreCapabilities.map((item) => ({ name: item.name, description: item.outcome })),
    requirements: proposal.coreCapabilities.map((item) => ({
      title: item.name, description: item.outcome, category: "Functional", priority: item.priority,
      acceptanceCriteria: [`The user can complete the ${item.name.toLowerCase()} workflow.`, item.outcome],
    })),
    clarificationQuestions: proposal.openQuestions.map((item) => ({
      question: item.question, reason: item.whyItMatters, priority: item.blocking ? "High" : "Low",
    })),
    assumptions: proposal.assumptions,
    constraints: [proposal.costAndComplexity],
    risks: proposal.risks.map((item) => ({ risk: item.risk, mitigation: item.response })),
  };

  const architecture: ArchitectureOutput = {
    overview: `${proposal.architecture.style}. ${proposal.productSummary}`,
    architectureStyle: proposal.architecture.style,
    components: proposal.architecture.components.map((item) => ({ name: item.name, responsibility: item.responsibility, boundaries: [] })),
    recommendedStack: proposal.architecture.stack.map((item) => ({ layer: item.layer, choice: item.choice, rationale: item.reason })),
    dataModel: proposal.architecture.dataModel.map((item) => ({ entity: item.entity, purpose: item.purpose, keyFields: [] })),
    integrations: proposal.architecture.integrations.map((item) => ({ name: item.name, purpose: item.purpose, failureMode: "Handle provider failures explicitly; preserve user data and allow a safe retry." })),
    security: [...proposal.securityAndPrivacy,
      "Validate all input on the server and fail closed when authorization cannot be verified.",
      "Keep credentials and private configuration out of client bundles, logs and generated artifacts.",
    ].slice(0, Math.max(2, proposal.securityAndPrivacy.length)).slice(0, 12),
    deployment: `Deployment must support the approved architecture and remain within the stated operating constraints. ${proposal.costAndComplexity}`,
    tradeoffs: proposal.risks.slice(0, 10).map((item) => ({ decision: item.risk, rationale: item.response, alternative: "Defer the affected capability until its need is validated." })),
    openDecisions: proposal.openQuestions.filter((item) => !item.blocking).map((item) => `${item.question} ${item.whyItMatters}`),
  };

  return { ok: true, discovery, architecture, requirements };
}
