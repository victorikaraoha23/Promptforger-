import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { generateProjectStage, isDeterministicTestAiEnabled } from "@/lib/ai/generate";
import { extractProjectSources, redactSensitiveText } from "@/lib/project-sources";
import { roadmapSchema, type ArchitectureOutput, type DiscoveryOutput } from "@/lib/ai/schemas";
import { buildRoadmapTaskPayload, type RoadmapTaskPayload } from "@/lib/ai/roadmap-payload";
import { evaluateRoadmapQuality } from "@/lib/ai/roadmap-quality";

export const runtime = "nodejs";
export const maxDuration = 120;

const requestSchema = z.object({ stage: z.enum(["discovery", "architecture", "roadmap"]), answers: z.record(z.string(), z.string().max(2000)).optional() });
type RouteContext = { params: Promise<{ projectId: string }> };

export async function POST(request: Request, { params }: RouteContext) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Choose a valid planning stage." }, { status: 400 });

  const { projectId } = await params;
  const { stage, answers = {} } = parsed.data;
  const { data: project, error: projectError } = await supabase.from("projects")
    .select("id, name, description, github_url, archived_at").eq("id", projectId).eq("owner_id", user.id).single();
  if (projectError || !project) return NextResponse.json({ error: "Project not found." }, { status: 404 });
  if (project.archived_at) return NextResponse.json({ error: "Restore this project before generating a plan." }, { status: 409 });

  const { data: lockAcquired, error: lockError } = await supabase.rpc("acquire_project_generation_lock", { p_project_id: projectId });
  if (lockError) return NextResponse.json({ error: "Project planning is temporarily unavailable. Apply the latest database migration and retry." }, { status: 503 });
  if (!lockAcquired) return NextResponse.json({ error: "Another planning operation is already running for this project. Wait for it to finish, then retry." }, { status: 409 });

  try {
  const { data: lockedProject, error: lockedProjectError } = await supabase.from("projects")
    .select("id, name, description, github_url, archived_at").eq("id", projectId).eq("owner_id", user.id).single();
  if (lockedProjectError || !lockedProject) return NextResponse.json({ error: "Project not found." }, { status: 404 });
  if (lockedProject.archived_at) return NextResponse.json({ error: "Restore this project before generating a plan." }, { status: 409 });
  const projectForGeneration = lockedProject;

  const [discoveryResult, architectureResult, tasksResult] = await Promise.all([
    supabase.from("project_analyses").select("content, answers, approved_at, version").eq("project_id", projectId).eq("owner_id", user.id).eq("kind", "discovery").order("version", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("project_analyses").select("content, approved_at, version, source_version").eq("project_id", projectId).eq("owner_id", user.id).eq("kind", "architecture").order("version", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("project_tasks").select("id").eq("project_id", projectId).eq("owner_id", user.id).limit(1),
  ]);
  if (discoveryResult.error || architectureResult.error || tasksResult.error) return NextResponse.json({ error: "Project planning state could not be loaded. Please retry." }, { status: 500 });
  const previousDiscovery = discoveryResult.data;
  const previousArchitecture = architectureResult.data;
  const existingTasks = tasksResult.data;
  if (stage === "architecture" && !previousDiscovery?.approved_at) return NextResponse.json({ error: "Review and approve the discovery brief before generating architecture." }, { status: 409 });
  if (stage === "roadmap" && (!previousDiscovery?.approved_at || !previousArchitecture?.approved_at || previousArchitecture.source_version !== previousDiscovery.version)) return NextResponse.json({ error: "Approve the latest discovery and an architecture generated from that discovery before generating the roadmap." }, { status: 409 });
  if (existingTasks?.length && stage !== "roadmap") return NextResponse.json({ error: "Discovery and architecture are locked after roadmap generation so existing task history stays consistent." }, { status: 409 });
  if (stage === "roadmap" && existingTasks?.length) return NextResponse.json({ error: "A roadmap already exists for this project. Continue with its tasks instead of generating duplicates." }, { status: 409 });

  try {
    const sources = await extractProjectSources(supabase, user.id, projectId);
    const githubContext = projectForGeneration.github_url ? await fetchPublicReadme(projectForGeneration.github_url) : "";
    const sourceContext = redactSensitiveText([sources.text, githubContext].filter(Boolean).join("\n\n")).slice(0, 65_000);
    const safeProjectDescription = redactSensitiveText(projectForGeneration.description ?? "");
    const { data: requirements, error: requirementsError } = await supabase.from("requirements")
      .select("title, description, category, priority, acceptance_criteria")
      .eq("project_id", projectId).eq("owner_id", user.id).order("position");
    if (requirementsError) return NextResponse.json({ error: "Project requirements could not be loaded. Please retry." }, { status: 500 });

    if (!isDeterministicTestAiEnabled()) {
      const { data: usageReserved, error: usageError } = await supabase.rpc("reserve_generation_usage");
      if (usageError) return NextResponse.json({ error: "Could not reserve planning usage. Apply the latest database migration and retry." }, { status: 503 });
      if (!usageReserved) return NextResponse.json({ error: "Daily planning limit reached (20 generations in 24 hours). Try again later." }, { status: 429 });
    }

    const generated = await generateProjectStage({
      stage, projectName: projectForGeneration.name, projectDescription: safeProjectDescription, sourceContext,
      answers: stage === "architecture" ? { ...previousDiscovery?.answers, ...answers } : answers,
      requirements: requirements ?? [],
      discovery: previousDiscovery?.content as DiscoveryOutput | undefined,
      architecture: previousArchitecture?.content as ArchitectureOutput | undefined,
      imageParts: sources.images,
    });

    let taskPayload: RoadmapTaskPayload[] = [];
    let qualityReport: ReturnType<typeof evaluateRoadmapQuality> | null = null;
    let contentToCommit: Record<string, unknown> = generated.content as unknown as Record<string, unknown>;
    if (stage === "roadmap") {
      const prepared = buildRoadmapTaskPayload({
        roadmap: roadmapSchema.parse(generated.content),
        project: { name: projectForGeneration.name, description: safeProjectDescription },
        discovery: previousDiscovery?.content as DiscoveryOutput | undefined,
        architecture: previousArchitecture?.content as ArchitectureOutput | undefined,
      });
      if (!prepared.ok) return NextResponse.json({ error: prepared.error }, { status: 422 });
      taskPayload = prepared.tasks;
      qualityReport = evaluateRoadmapQuality({
        ...roadmapSchema.parse(generated.content),
        approvedContext: [
          projectForGeneration.description,
          previousDiscovery?.content?.projectSummary,
          ...(requirements ?? []).map((item) => `${item.title} ${item.description}`),
          previousArchitecture?.content?.overview,
          previousArchitecture?.content?.deployment,
          ...(previousArchitecture?.content?.recommendedStack ?? []).flatMap((item: { layer: string; choice: string; rationale?: string }) => [item.layer, item.choice, item.rationale]),
          ...(previousArchitecture?.content?.components ?? []).flatMap((component: { name: string; responsibility: string; boundaries?: string[] }) => [
            component.name,
            component.responsibility,
            ...(component.boundaries ?? []),
          ]),
        ].filter(Boolean).join("\n"),
        approvedStack: previousArchitecture?.content?.recommendedStack?.map((item: { layer: string; choice: string }) => `${item.layer}: ${item.choice}`) ?? [],
      });
      contentToCommit = { ...generated.content, qualityReport };
    }

    const { data: committed, error: commitError } = await supabase.rpc("commit_project_generation", {
      p_project_id: projectId,
      p_kind: stage,
      p_content: contentToCommit,
      p_answers: answers,
      p_source_version: stage === "architecture" ? previousDiscovery?.version ?? null : stage === "roadmap" ? previousArchitecture?.version ?? null : null,
      p_model: generated.model,
      p_input_tokens: generated.inputTokens,
      p_output_tokens: generated.outputTokens,
      p_tasks: taskPayload,
      p_phase: stage === "discovery" ? "Product discovery" : stage === "architecture" ? "Architecture review" : "Implementation planning",
    });
    if (commitError || !committed?.analysis) {
      const message = commitError?.message ?? "The generated plan could not be committed.";
      const conflict = /approve|already exists|locked|stale|workflow lock|archived/i.test(message);
      return NextResponse.json(
        { error: conflict ? message : "The generated plan could not be saved. No partial planning records were committed." },
        { status: conflict ? 409 : 500 },
      );
    }

    return NextResponse.json({ analysis: committed.analysis, sourceWarnings: sources.failures, qualityReport, publicRepositoryReadmeLoaded: Boolean(githubContext) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const safeMessage = message.includes("AI planning is not configured")
      ? message
      : "Planning could not be generated. Check your source files and AI Gateway configuration, then retry.";
    return NextResponse.json({ error: safeMessage }, { status: 502 });
  }
  } finally {
    await supabase.rpc("release_project_generation_lock", { p_project_id: projectId });
  }
}

async function fetchPublicReadme(repositoryUrl: string): Promise<string> {
  let url: URL;
  try { url = new URL(repositoryUrl); } catch { return ""; }
  if (url.hostname !== "github.com") return "";
  const segments = url.pathname.split("/").filter(Boolean);
  if (segments.length < 2) return "";
  const [owner, repository] = segments;
  if (!/^[a-zA-Z0-9_.-]{1,100}$/.test(owner) || !/^[a-zA-Z0-9_.-]{1,100}$/.test(repository)) return "";
  try {
    const response = await fetch(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository.replace(/\.git$/, ""))}/readme`, {
      headers: { Accept: "application/vnd.github.raw+json", "X-GitHub-Api-Version": "2022-11-28" },
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return "";
    return (await response.text()).slice(0, 24_000);
  } catch {
    return "";
  }
}
