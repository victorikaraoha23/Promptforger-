import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createZip } from "@/lib/exports/zip";
import { redactSensitiveText } from "@/lib/security/redact";

export const runtime = "nodejs";
type Context = { params: Promise<{ projectId: string }> };
type Row = Record<string, unknown>;
const rows = (v: unknown): Row[] => Array.isArray(v) ? v.filter((x): x is Row => Boolean(x && typeof x === "object")) : [];
const strs = (v: unknown): string[] => Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
const val = (v: unknown, fallback = "Not specified") => typeof v === "string" && v.trim() ? v.trim() : fallback;
const bullets = (v: string[]) => v.length ? v.map((x) => "- " + x).join("\n") : "- None recorded.";
const safeName = (v: string) => v.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 64) || "promptforge-project";
const sanitizeExportValue = (value: unknown): unknown => {
  if (typeof value === "string") return redactSensitiveText(value);
  if (Array.isArray(value)) return value.map(sanitizeExportValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, nested]) => [key, sanitizeExportValue(nested)]));
  }
  return value;
};

export async function GET(_request: Request, { params }: Context) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Sign in to download this project handoff." }, { status: 401 });
  const { projectId } = await params;
  const { data: project } = await supabase.from("projects").select("id,name,description,context_version,phase,archived_at")
    .eq("id", projectId).eq("owner_id", user.id).single();
  if (!project) return NextResponse.json({ error: "Project not found." }, { status: 404 });
  if (project.archived_at) return NextResponse.json({ error: "Restore this project before exporting its handoff." }, { status: 409 });

  const [blueprintResult, analysisResult, taskResult, requirementResult] = await Promise.all([
    supabase.from("project_blueprints").select("id,version,context_version,content,approved_at").eq("project_id", projectId).eq("owner_id", user.id).order("version", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("project_analyses").select("id,kind,version,context_version,content,answers,source_blueprint_id").eq("project_id", projectId).eq("owner_id", user.id).order("version", { ascending: false }),
    supabase.from("project_tasks").select("id,task_key,phase,title,description,status,priority,acceptance_criteria,verification,prompt,blocker,notes,evidence,position,source_blueprint_id").eq("project_id", projectId).eq("owner_id", user.id).neq("status", "superseded").order("position"),
    supabase.from("requirements").select("title,description,category,priority,status,acceptance_criteria").eq("project_id", projectId).eq("owner_id", user.id).neq("status", "Superseded").order("position"),
  ]);
  if (analysisResult.error || taskResult.error || requirementResult.error) return NextResponse.json({ error: "Project planning data could not be loaded." }, { status: 500 });
  const blueprint = blueprintResult.data;
  if (!blueprint || !blueprint.approved_at || blueprint.context_version !== project.context_version) {
    return NextResponse.json({ error: "Approve the latest project direction before exporting an agent handoff." }, { status: 409 });
  }
  const analyses = (analysisResult.data ?? []).filter((x) => x.source_blueprint_id === blueprint.id && x.context_version === project.context_version);
  const discovery = analyses.find((x) => x.kind === "discovery")?.content as Row | undefined;
  const architecture = analyses.find((x) => x.kind === "architecture")?.content as Row | undefined;
  const roadmap = analyses.find((x) => x.kind === "roadmap")?.content as Row | undefined;
  // The roadmap analysis is the source-of-truth freshness check. Preserve every active task,
  // including unchanged tasks carried forward from an earlier blueprint revision.
  const tasks = taskResult.data ?? [];
  if (!discovery || !architecture || !roadmap || tasks.length === 0) {
    return NextResponse.json({ error: "Generate the implementation plan from the approved direction before exporting the handoff." }, { status: 409 });
  }
  const { data: dependencies, error: dependencyError } = await supabase.from("project_task_dependencies").select("task_id,depends_on_task_id").in("task_id", tasks.map((x) => x.id));
  if (dependencyError) return NextResponse.json({ error: "Task dependencies could not be loaded." }, { status: 500 });

  const proposal = blueprint.content as Row;
  const proposalArchitecture = (proposal.architecture && typeof proposal.architecture === "object" ? proposal.architecture : {}) as Row;
  const stack = rows(proposalArchitecture.stack).map((x) => "- " + val(x.layer) + ": " + val(x.choice) + " — " + val(x.reason));
  const capabilities = rows(proposal.coreCapabilities).map((x) => "### " + val(x.name) + "\n\n" + val(x.outcome) + "\n\nPriority: " + val(x.priority));
  const users = rows(proposal.targetUsers).map((x) => "- " + val(x.role) + ": " + val(x.need));
  const questions = rows(proposal.openQuestions).map((x) => "- [" + (x.blocking ? "BLOCKING" : "NON-BLOCKING") + "] " + val(x.question) + " — " + val(x.whyItMatters));
  const risks = rows(proposal.risks).map((x) => "- " + val(x.risk) + " Mitigation: " + val(x.response));
  const requirements = (requirementResult.data ?? []).map((x, i) => "### " + (i + 1) + ". " + x.title + "\n- Category: " + x.category + "\n- Priority: " + x.priority + "\n- Status: " + x.status + "\n- Description: " + x.description + "\n- Acceptance criteria: " + (x.acceptance_criteria || "Not specified"));
  const taskMap = new Map(tasks.map((x) => [x.id, x]));
  const dependencyLines = (dependencies ?? []).map((x) => {
    const task = taskMap.get(x.task_id); const prereq = taskMap.get(x.depends_on_task_id);
    return task && prereq ? "- " + task.task_key + " depends on " + prereq.task_key : null;
  }).filter((x): x is string => Boolean(x));
  const taskDocs = tasks.map((task, i) => {
    const criteria = strs(task.acceptance_criteria);
    const deps = (dependencies ?? []).filter((x) => x.task_id === task.id).map((x) => taskMap.get(x.depends_on_task_id)?.task_key ?? "Unknown");
    return "## " + task.task_key + " — " + task.title + "\n\n- Phase: " + task.phase + "\n- Order: " + (i + 1) + "\n- Priority: " + task.priority + "\n- Status: " + task.status + "\n- Depends on: " + (deps.join(", ") || "None") + "\n\n" + task.description + "\n\n### Acceptance criteria\n" + bullets(criteria) + "\n\n### Verification\n" + val(task.verification) + "\n\n### Agent prompt\n\n" + val(task.prompt) + (task.notes ? "\n\n### Existing notes\n" + task.notes : "") + (task.blocker ? "\n\n### Blocker\n" + task.blocker : "") + (task.evidence ? "\n\n### User-reported evidence\n" + task.evidence : "");
  });
  const productSummary = val(proposal.productSummary);
  const docs = [
    { path: "README.md", content: "# " + project.name + "\n\n" + val(project.description) + "\n\n## Product direction\n\n" + productSummary + "\n\nGenerated from approved blueprint v" + blueprint.version + " and project context v" + project.context_version + ". Read AGENT_INSTRUCTIONS.md first.\n\nIncluded: PRODUCT_SPEC.md, ARCHITECTURE.md, IMPLEMENTATION_PLAN.md, AGENT_INSTRUCTIONS.md, DECISIONS.md, SECURITY.md, TESTING.md and project-context.json.\n" },
    { path: "PRODUCT_SPEC.md", content: "# Product specification\n\n## Summary\n\n" + productSummary + "\n\n## Target users\n\n" + (users.join("\n") || "- Not specified.") + "\n\n## Core capabilities\n\n" + (capabilities.join("\n\n") || "Not specified.") + "\n\n## Approved requirements\n\n" + (requirements.join("\n\n") || "None recorded.") + "\n\n## Constraints\n\n" + val(proposal.costAndComplexity) + "\n\n## Open questions\n\n" + (questions.join("\n") || "- None recorded.") + "\n" },
    { path: "ARCHITECTURE.md", content: "# Architecture\n\n## Overview\n\n" + val(architecture.overview) + "\n\n## Style\n\n" + val(architecture.architectureStyle) + "\n\n## Stack\n\n" + (stack.join("\n") || "- Not specified.") + "\n\n## Components\n\n" + bullets(rows(architecture.components).map((x) => val(x.name) + ": " + val(x.responsibility))) + "\n\n## Data model\n\n" + bullets(rows(architecture.dataModel).map((x) => val(x.entity) + ": " + val(x.purpose))) + "\n\n## Integrations\n\n" + bullets(rows(architecture.integrations).map((x) => val(x.name) + ": " + val(x.purpose) + ". Failure handling: " + val(x.failureMode))) + "\n\n## Security\n\n" + bullets(strs(architecture.security)) + "\n\n## Deployment\n\n" + val(architecture.deployment) + "\n\n## Trade-offs\n\n" + bullets(rows(architecture.tradeoffs).map((x) => val(x.decision) + ": " + val(x.rationale) + ". Alternative: " + val(x.alternative))) + "\n" },
    { path: "IMPLEMENTATION_PLAN.md", content: "# Implementation plan\n\nGenerated from approved blueprint v" + blueprint.version + ". Follow task order and dependencies.\n\n## Phases\n\n" + bullets(rows(roadmap.phases).map((x) => val(x.title) + ": " + val(x.objective))) + "\n\n## Dependencies\n\n" + (dependencyLines.join("\n") || "- None recorded.") + "\n\n## Detailed tasks\n\n" + taskDocs.join("\n\n---\n\n") + "\n" },
    { path: "AGENT_INSTRUCTIONS.md", content: "# Instructions for the coding agent\n\nYou are the senior engineer implementing this product. Read every document first.\n\n1. Treat the product specification, architecture and implementation plan as the approved source of truth.\n2. Implement only approved scope. Do not invent features, integrations, business rules or infrastructure.\n3. Respect task dependencies; implement the earliest unblocked task first.\n4. Inspect the existing repository and preserve its conventions. Do not replace the stack without a concrete blocker.\n5. Stop and ask the user about blocking ambiguities. Label non-blocking assumptions explicitly.\n6. Never commit secrets or real credentials. Use environment variables and placeholder-only examples.\n7. Add tests for meaningful behaviour and run relevant checks.\n8. Never claim tests, features or deployments are complete unless verified.\n9. Preserve user data and migrations. Do not perform destructive changes without approval.\n10. After each task, report changes, tests, risks and the next unblocked task.\n\n## Risks\n\n" + (risks.join("\n") || "- None recorded.") + "\n" },
    { path: "DECISIONS.md", content: "# Decisions and assumptions\n\n## Approved baseline\n\n- Blueprint version: " + blueprint.version + "\n- Architecture style: " + val(proposalArchitecture.style) + "\n" + stack.join("\n") + "\n\n## Assumptions\n\n" + bullets(strs(proposal.assumptions)) + "\n\n## Unresolved questions\n\n" + (questions.join("\n") || "- None recorded.") + "\n" },
    { path: "SECURITY.md", content: "# Security requirements\n\n" + bullets([...strs(proposal.securityAndPrivacy), "Never commit API keys, tokens, passwords, private keys or production credentials.", "Enforce server-side authorization for every user-owned resource.", "Validate untrusted input and use least-privilege permissions.", "Redact secrets and personal data from logs."]) + "\n" },
    { path: "TESTING.md", content: "# Testing and acceptance\n\n- Derive tests from each task acceptance criterion.\n- Cover success paths, validation failures, authorization boundaries and relevant edge cases.\n- Verify dependencies and error recovery in multi-step workflows.\n- Run lint, typecheck, unit tests and production build where supported.\n- Report skipped tests and environmental blockers.\n\n## Task acceptance criteria\n\n" + taskDocs.map((x) => x.split("### Acceptance criteria")[1]?.split("### Verification")[0] ?? "").join("\n") + "\n" },
    { path: "project-context.json", content: JSON.stringify(sanitizeExportValue({ schemaVersion: 1, generatedBy: "PromptForge", project: { id: project.id, name: project.name, description: project.description, phase: project.phase, contextVersion: project.context_version }, blueprint: { id: blueprint.id, version: blueprint.version, approvedAt: blueprint.approved_at }, product: proposal, discovery, architecture, roadmap, requirements: requirementResult.data ?? [], tasks, dependencies: dependencies ?? [], provenance: { generatedAt: new Date().toISOString(), assumptionsAreNotApprovedRequirements: true } }), null, 2) + "\n" },
  ];
  try {
    const safeDocs = docs.map((doc) => ({ ...doc, content: redactSensitiveText(doc.content) }));
    const archive = createZip(safeDocs);
    return new NextResponse(new Uint8Array(archive), { status: 200, headers: { "Content-Type": "application/zip", "Content-Disposition": 'attachment; filename="' + safeName(project.name) + '-agent-handoff.zip"', "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  } catch {
    return NextResponse.json({ error: "The handoff archive could not be created. Retry the export." }, { status: 500 });
  }
}
