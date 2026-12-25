import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { generateProjectStage } from "@/lib/ai/generate";
import { buildAtomicTaskPrompt } from "@/lib/ai/task-prompt";
import { extractProjectSources, redactSensitiveText } from "@/lib/project-sources";
import { roadmapSchema, type ArchitectureOutput, type DiscoveryOutput, type RoadmapOutput } from "@/lib/ai/schemas";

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

    const { data: usageReserved, error: usageError } = await supabase.rpc("reserve_generation_usage");
    if (usageError) return NextResponse.json({ error: "Could not reserve planning usage. Apply the latest database migration and retry." }, { status: 503 });
    if (!usageReserved) return NextResponse.json({ error: "Daily planning limit reached (20 generations in 24 hours). Try again later." }, { status: 429 });

    const generated = await generateProjectStage({
      stage, projectName: projectForGeneration.name, projectDescription: safeProjectDescription, sourceContext,
      answers: stage === "architecture" ? { ...previousDiscovery?.answers, ...answers } : answers,
      requirements: requirements ?? [],
      discovery: previousDiscovery?.content as DiscoveryOutput | undefined,
      architecture: previousArchitecture?.content as ArchitectureOutput | undefined,
      imageParts: sources.images,
    });

    let createdTaskIds: string[] = [];
    if (stage === "roadmap") {
      const savedTasks = await persistRoadmap(supabase, {
        projectId,
        ownerId: user.id,
        roadmap: roadmapSchema.parse(generated.content),
        project: { name: projectForGeneration.name, description: safeProjectDescription },
        discovery: previousDiscovery?.content as DiscoveryOutput | undefined,
        architecture: previousArchitecture?.content as ArchitectureOutput | undefined,
      });
      if (!savedTasks.ok) return NextResponse.json({ error: savedTasks.error }, { status: 422 });
      createdTaskIds = savedTasks.taskIds;
    }

    const { data: latest } = await supabase.from("project_analyses").select("version")
      .eq("project_id", projectId).eq("owner_id", user.id).eq("kind", stage)
      .order("version", { ascending: false }).limit(1).maybeSingle();
    const { data: analysis, error: saveError } = await supabase.from("project_analyses").insert({
      project_id: projectId, owner_id: user.id, kind: stage, version: (latest?.version ?? 0) + 1,
      content: generated.content, answers,
      source_version: stage === "architecture" ? previousDiscovery?.version ?? null : stage === "roadmap" ? previousArchitecture?.version ?? null : null,
      model: generated.model, input_tokens: generated.inputTokens, output_tokens: generated.outputTokens,
    }).select("id, kind, version, source_version, content, answers, approved_at, created_at").single();

    if (saveError || !analysis) {
      if (createdTaskIds.length) await supabase.from("project_tasks").delete().in("id", createdTaskIds);
      return NextResponse.json({ error: "The plan was generated but could not be saved. Please retry." }, { status: 500 });
    }

    await supabase.from("project_activity").insert({
      project_id: projectId, owner_id: user.id, event_type: `${stage}_generated`,
      summary: stage === "discovery" ? "Discovery brief generated" : stage === "architecture" ? "Architecture proposal generated" : "Implementation roadmap generated",
      details: { analysis_id: analysis.id, version: analysis.version, model: generated.model },
    });
    await supabase.from("projects").update({
      phase: stage === "discovery" ? "Product discovery" : stage === "architecture" ? "Architecture review" : "Implementation planning",
      status: stage === "discovery" ? "discovery" : "planning",
    }).eq("id", projectId).eq("owner_id", user.id);

    return NextResponse.json({ analysis, sourceWarnings: sources.failures, publicRepositoryReadmeLoaded: Boolean(githubContext) });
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

async function persistRoadmap(supabase: Awaited<ReturnType<typeof createClient>>, input: {
  projectId: string;
  ownerId: string;
  roadmap: RoadmapOutput;
  project: { name: string; description: string };
  discovery?: DiscoveryOutput;
  architecture?: ArchitectureOutput;
}): Promise<{ ok: true; taskIds: string[] } | { ok: false; error: string }> {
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
  const { data: inserted, error } = await supabase.from("project_tasks").insert(tasks.map((task, index) => ({
    project_id: input.projectId, owner_id: input.ownerId, task_key: task.key, phase: phaseByKey.get(task.phaseKey) ?? "Foundation",
    title: task.title, description: task.description, priority: task.priority, acceptance_criteria: task.acceptanceCriteria,
    verification: task.verification,
    prompt: redactSensitiveText(buildAtomicTaskPrompt({
      projectName: input.project.name,
      projectDescription: input.project.description,
      discoverySummary: input.discovery?.projectSummary,
      architecture: input.architecture,
      task: {
        key: task.key, title: task.title, description: task.description, priority: task.priority,
        acceptanceCriteria: task.acceptanceCriteria, verification: task.verification, prompt: task.prompt,
      },
      prerequisites: task.dependsOn.map((key) => taskByKey.get(key)!.title),
    })),
    position: index, status: task.dependsOn.length ? "todo" : "ready",
  }))).select("id, task_key");
  if (error || !inserted || inserted.length !== tasks.length) {
    // The bulk insert is atomic; no partial rows remain when it fails.
    return { ok: false, error: "The roadmap tasks could not be saved. Please retry." };
  }
  const taskIdByKey = new Map(inserted.map((row) => [row.task_key, row.id]));
  const dependencyRows = tasks.flatMap((task) => task.dependsOn.map((key) => ({
    task_id: taskIdByKey.get(task.key)!, depends_on_task_id: taskIdByKey.get(key)!, owner_id: input.ownerId,
  })));
  if (dependencyRows.length) {
    const { error: dependencyError } = await supabase.from("project_task_dependencies").insert(dependencyRows);
    if (dependencyError) {
      await supabase.from("project_tasks").delete().in("id", inserted.map((row) => row.id));
      return { ok: false, error: "The task dependencies could not be saved. Please retry generation." };
    }
  }
  return { ok: true, taskIds: inserted.map((row) => row.id) };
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
    visiting.delete(key); visited.add(key); return false;
  }
  return tasks.some((task) => visit(task.key));
}
