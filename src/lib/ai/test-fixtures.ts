import type { ArchitectureOutput, DiscoveryOutput, RoadmapOutput } from "./schemas";
import type { GenerationStage } from "./generate";

const discovery: DiscoveryOutput = {
  projectSummary: "A focused project workspace that turns an idea and its source material into an approved, actionable software delivery plan.",
  targetUsers: [
    { role: "Solo software builder", needs: ["A clear sequence of implementation work", "Decisions and constraints kept in one place"] },
    { role: "Small product team", needs: ["Shared requirements and architecture decisions", "Visible task ownership and progress"] },
  ],
  coreWorkflows: [
    { name: "Prepare a project brief", description: "A builder records the product goal and attaches relevant source material." },
    { name: "Review a delivery plan", description: "The builder reviews discovery, approves architecture, and tracks implementation tasks." },
  ],
  requirements: [
    { title: "Persist approved planning decisions", description: "Keep discovery and architecture decisions attached to the project across sessions.", category: "Functional", priority: "Must", acceptanceCriteria: ["Approved discovery remains visible after reload.", "Architecture approval references the current discovery version."] },
    { title: "Track implementation work", description: "Show tasks, dependencies, statuses, and user-reported verification evidence.", category: "Functional", priority: "Must", acceptanceCriteria: ["Tasks are ordered by roadmap position.", "Task status and notes persist after reload."] },
  ],
  clarificationQuestions: [],
  assumptions: ["The first release is operated by an authenticated project owner."],
  constraints: ["Planning must not execute or deploy application code."],
  risks: [{ risk: "Generated plans may contain unsupported assumptions.", mitigation: "Require explicit human review and approval before roadmap generation." }],
};

const architecture: ArchitectureOutput = {
  overview: "A server-rendered web application with a thin authenticated API layer and a managed PostgreSQL data store. Planning artifacts are generated on the server, validated against schemas, and committed atomically so the browser never owns privileged credentials or partial writes.",
  architectureStyle: "Modular monolith",
  components: [
    { name: "Workspace UI", responsibility: "Collect project context and display reviewable planning artifacts.", boundaries: ["No privileged database access", "No direct model provider credentials"] },
    { name: "Planning API", responsibility: "Authorize requests, validate inputs, coordinate generation, and commit versioned artifacts.", boundaries: ["Owner-scoped access", "Atomic database writes"] },
  ],
  recommendedStack: [
    { layer: "Web application", choice: "Next.js and TypeScript", rationale: "One deployable application keeps the initial operating surface small." },
    { layer: "Data and authentication", choice: "Supabase", rationale: "Managed PostgreSQL and owner-scoped authentication avoid a separate backend service." },
  ],
  dataModel: [{ entity: "Project", purpose: "Owns source context, planning versions, tasks, and activity.", keyFields: ["id", "owner_id", "context_version"] }],
  integrations: [{ name: "AI Gateway", purpose: "Generate structured planning artifacts from approved project context.", failureMode: "Return a recoverable error and do not commit partial planning data." }],
  security: ["Every project read and write is scoped to the authenticated owner.", "Model credentials remain server-side and source material is treated as untrusted input."],
  deployment: "Deploy the Next.js application to a managed hosting platform and keep database migrations versioned with the repository.",
  tradeoffs: [{ decision: "Use a modular monolith for the first release.", rationale: "It reduces deployment and operational overhead while boundaries remain explicit.", alternative: "Separate services would add network and deployment complexity without a current scaling requirement." }],
  openDecisions: [],
};

const roadmap: RoadmapOutput = {
  phases: [
    { key: "project-foundation", title: "Project foundation", objective: "Establish authenticated project records and durable planning context." },
    { key: "delivery-workflow", title: "Delivery workflow", objective: "Turn approved planning decisions into trackable implementation work." },
  ],
  tasks: [
    {
      key: "persist-project-context", phaseKey: "project-foundation", title: "Persist project context and ownership", description: "Store the project brief under its authenticated owner and retrieve it safely.", priority: "Must",
      acceptanceCriteria: ["An owner can create and retrieve their project brief.", "A different authenticated owner cannot read the project."],
      verification: "Create a project, reload the workspace, and verify the brief remains visible; attempt an owner-mismatched API read and expect a not-found response.", dependsOn: [],
      prompt: "Implement owner-scoped project context persistence. Include the data contract, authorization boundary, migrations, tests, and a report of any assumptions.",
    },
    {
      key: "approve-product-discovery", phaseKey: "project-foundation", title: "Review and approve product discovery", description: "Present users, workflows, requirements, assumptions, and open questions for owner review.", priority: "Must",
      acceptanceCriteria: ["Discovery is stored as a versioned artifact.", "Approval is required before architecture generation."],
      verification: "Run the authenticated lifecycle test; assert the approved discovery remains visible after reload and architecture generation is enabled only for its current version.", dependsOn: ["persist-project-context"],
      prompt: "Implement the discovery review and approval flow. Validate version ownership and approval state on the server; add tests for missing and stale approvals.",
    },
    {
      key: "approve-system-architecture", phaseKey: "delivery-workflow", title: "Approve a maintainable system architecture", description: "Generate a scoped architecture from the latest approved discovery and persist the review decision.", priority: "Must",
      acceptanceCriteria: ["Architecture records the discovery version it was based on.", "A stale or unapproved discovery cannot authorize roadmap generation."],
      verification: "Run the authenticated lifecycle test; assert the approved architecture references the latest discovery version and a stale discovery cannot authorize roadmap generation.", dependsOn: ["approve-product-discovery"],
      prompt: "Implement architecture generation and approval using the approved discovery version. Preserve server-side validation and add stale-version regression tests.",
    },
    {
      key: "generate-build-roadmap", phaseKey: "delivery-workflow", title: "Generate a dependency-aware build roadmap", description: "Create ordered phases and atomic tasks with acceptance criteria, verification steps, dependencies, and coding prompts.", priority: "Must",
      acceptanceCriteria: ["Roadmap tasks are persisted with valid dependency references.", "The implementation plan can be exported as Markdown."],
      verification: "Run the authenticated lifecycle test; assert every dependency key resolves, the dependency graph is acyclic, task status persists after reload, and the Markdown export contains the task prompts.", dependsOn: ["approve-system-architecture"],
      prompt: "Implement dependency-aware roadmap persistence and Markdown export. Validate unique task keys, phase references, and acyclic dependencies before committing any tasks.",
    },
  ],
};

export function createTestGeneration(stage: GenerationStage) {
  const content = stage === "discovery" ? discovery : stage === "architecture" ? architecture : roadmap;
  return {
    content,
    model: "promptforge-deterministic-test-fixture",
    inputTokens: 0,
    outputTokens: 0,
  };
}
