import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { generateProjectStage } from "@/lib/ai/generate";
import { buildBlueprintPlanningInputs } from "@/lib/ai/blueprint-package";
import { buildRoadmapTaskPayload } from "@/lib/ai/roadmap-payload";
import { evaluateRoadmapQuality } from "@/lib/ai/roadmap-quality";
import { roadmapSchema, type RoadmapOutput } from "@/lib/ai/schemas";
import { consultationProposalSchema } from "@/lib/ai/consultation";

export const runtime = "nodejs";
export const maxDuration = 120;

type RouteContext = { params: Promise<{ projectId: string; blueprintId: string }> };
const paramsSchema = z.object({ projectId: z.string().uuid(), blueprintId: z.string().uuid() });

export async function POST(_request: Request, { params }: RouteContext) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });
  const parsedParams = paramsSchema.safeParse(await params);
  if (!parsedParams.success) return NextResponse.json({ error: "Project or blueprint not found." }, { status: 404 });
  const { projectId, blueprintId } = parsedParams.data;

  const { data: acquired, error: lockError } = await supabase.rpc("acquire_project_generation_lock", { p_project_id: projectId });
  if (lockError) return NextResponse.json({ error: "Build package generation is unavailable. Apply the latest database migration and retry." }, { status: 503 });
  if (!acquired) return NextResponse.json({ error: "Another project operation is running. Wait for it to finish, then retry." }, { status: 409 });

  try {
    const [{ data: project, error: projectError }, { data: blueprint, error: blueprintError }, { data: existingTasks, error: tasksError }, { data: latestBlueprint, error: latestBlueprintError }] = await Promise.all([
      supabase.from("projects").select("id,name,description,context_version,archived_at")
        .eq("id", projectId).eq("owner_id", user.id).single(),
      supabase.from("project_blueprints").select("id,version,context_version,content,approved_at")
        .eq("id", blueprintId).eq("project_id", projectId).eq("owner_id", user.id).single(),
      supabase.from("project_tasks").select("id").eq("project_id", projectId).eq("owner_id", user.id).limit(1),
      supabase.from("project_blueprints").select("id").eq("project_id", projectId).eq("owner_id", user.id).order("version", { ascending: false }).limit(1).maybeSingle(),
    ]);
    if (projectError || !project) return NextResponse.json({ error: "Project not found." }, { status: 404 });
    if (project.archived_at) return NextResponse.json({ error: "Restore this project before generating its build package." }, { status: 409 });
    if (blueprintError || !blueprint) return NextResponse.json({ error: "Approved blueprint not found." }, { status: 404 });
    if (blueprint.context_version !== project.context_version) return NextResponse.json({ error: "This blueprint is based on older project information. Reassess and approve an updated direction first." }, { status: 409 });
    if (tasksError || latestBlueprintError) return NextResponse.json({ error: "Implementation history could not be checked." }, { status: 500 });
    if (latestBlueprint?.id !== blueprint.id) return NextResponse.json({ error: "Only the latest approved blueprint can generate a build package. No AI usage was reserved." }, { status: 409 });
    if (existingTasks?.length) return NextResponse.json({ error: "This project already has implementation tasks. Preserve that history; use change-impact planning before replacing the package." }, { status: 409 });

    const proposal = consultationProposalSchema.safeParse(blueprint.content);
    if (!proposal.success) return NextResponse.json({ error: "The approved blueprint is incomplete. Reopen Consultation and approve a complete proposal." }, { status: 422 });
    const mapped = buildBlueprintPlanningInputs(proposal.data);
    if (!mapped.ok) return NextResponse.json({ error: mapped.error }, { status: 422 });

    const { data: reserved, error: usageError } = await supabase.rpc("reserve_generation_usage");
    if (usageError) return NextResponse.json({ error: "Could not reserve AI usage. Retry shortly." }, { status: 503 });
    if (!reserved) return NextResponse.json({ error: "Daily AI planning limit reached. Try again later." }, { status: 429 });

    const generated = await generateProjectStage({
      stage: "roadmap",
      projectName: project.name,
      projectDescription: project.description,
      sourceContext: `APPROVED BLUEPRINT v${blueprint.version}\n${JSON.stringify(proposal.data)}`,
      requirements: mapped.requirements,
      discovery: mapped.discovery,
      architecture: mapped.architecture,
    });
    const roadmap = roadmapSchema.parse(generated.content) as RoadmapOutput;
    const prepared = buildRoadmapTaskPayload({
      roadmap,
      project: { name: project.name, description: project.description },
      discovery: mapped.discovery,
      architecture: mapped.architecture,
    });
    if (!prepared.ok) return NextResponse.json({ error: prepared.error }, { status: 422 });
    const qualityReport = evaluateRoadmapQuality({
      ...roadmap,
      approvedContext: [proposal.data.productSummary, ...mapped.requirements.map((item) => `${item.title} ${item.description}`),
        mapped.architecture.overview, mapped.architecture.deployment,
        ...mapped.architecture.recommendedStack.map((item) => `${item.layer}: ${item.choice}`),
        ...mapped.architecture.components.map((item) => `${item.name}: ${item.responsibility}`)].join("\n"),
      approvedStack: mapped.architecture.recommendedStack.map((item) => `${item.layer}: ${item.choice}`),
    });
    const roadmapContent = { ...roadmap, qualityReport, sourceBlueprintId: blueprint.id, sourceBlueprintVersion: blueprint.version };

    const { data: packageResult, error: commitError } = await supabase.rpc("commit_blueprint_build_package", {
      p_project_id: projectId,
      p_blueprint_id: blueprint.id,
      p_discovery: mapped.discovery,
      p_architecture: mapped.architecture,
      p_roadmap: roadmapContent,
      p_requirements: mapped.requirements,
      p_tasks: prepared.tasks,
      p_model: generated.model,
      p_input_tokens: generated.inputTokens,
      p_output_tokens: generated.outputTokens,
    });
    if (commitError || !packageResult) {
      const message = commitError?.message ?? "Build package could not be committed.";
      const conflict = /already exists|stale|not found|archived|lock|implementation roadmap/i.test(message);
      return NextResponse.json({ error: conflict ? message : "The build package could not be saved. No partial artifacts were committed." }, { status: conflict ? 409 : 500 });
    }
    return NextResponse.json({ package: packageResult, qualityReport });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    return NextResponse.json({ error: message.includes("AI planning is not configured") ? message : "The build package could not be generated. Check AI Gateway configuration and retry." }, { status: 502 });
  } finally {
    await supabase.rpc("release_project_generation_lock", { p_project_id: projectId });
  }
}
