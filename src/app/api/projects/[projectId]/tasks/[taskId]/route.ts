import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

type RouteContext = { params: Promise<{ projectId: string; taskId: string }> };
const updateSchema = z.object({
  status: z.enum(["ready", "in_progress", "blocked", "completed", "todo"]).optional(),
  blocker: z.string().max(1000).optional(),
  notes: z.string().max(3000).optional(),
  evidence: z.string().max(3000).optional(),
});

export async function PATCH(request: Request, { params }: RouteContext) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });
  const parsed = updateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || Object.keys(parsed.data).length === 0) return NextResponse.json({ error: "No valid task changes were supplied." }, { status: 400 });

  const { projectId, taskId } = await params;
  const { data: project } = await supabase.from("projects").select("archived_at").eq("id", projectId).eq("owner_id", user.id).single();
  if (!project) return NextResponse.json({ error: "Project not found." }, { status: 404 });
  if (project.archived_at) return NextResponse.json({ error: "Restore this project before changing task progress." }, { status: 409 });
  const { data: task, error: taskError } = await supabase.from("project_tasks")
    .select("id, title, status, phase").eq("id", taskId).eq("project_id", projectId).eq("owner_id", user.id).single();
  if (taskError || !task) return NextResponse.json({ error: "Task not found." }, { status: 404 });

  if (parsed.data.status && ["ready", "in_progress", "completed"].includes(parsed.data.status)) {
    const { data: dependencies, error } = await supabase.from("project_task_dependencies")
      .select("depends_on_task_id").eq("task_id", taskId).eq("owner_id", user.id);
    if (error) return NextResponse.json({ error: "Could not verify task prerequisites." }, { status: 500 });
    if (dependencies?.length) {
      const { data: prerequisites } = await supabase.from("project_tasks").select("id, status")
        .in("id", dependencies.map((item) => item.depends_on_task_id)).eq("project_id", projectId).eq("owner_id", user.id);
      if ((prerequisites ?? []).length !== dependencies.length || prerequisites?.some((item) => item.status !== "completed")) {
        return NextResponse.json({ error: "Complete the prerequisite tasks before moving this task forward." }, { status: 409 });
      }
    }
  }

  const update = parsed.data;
  if (update.status === "blocked" && !update.blocker?.trim()) return NextResponse.json({ error: "Add a short reason before marking this task as blocked." }, { status: 400 });
  if (update.status && update.status !== "blocked" && update.blocker === undefined) update.blocker = "";

  let readyDescendantsToReset: string[] = [];
  if (update.status && update.status !== "completed") {
    const { data: allDependencies, error: graphError } = await supabase.from("project_task_dependencies")
      .select("task_id, depends_on_task_id").eq("owner_id", user.id);
    if (graphError) return NextResponse.json({ error: "Could not verify downstream task dependencies." }, { status: 500 });
    const descendantIds = getDescendantTaskIds(taskId, allDependencies ?? []);
    if (descendantIds.length) {
      const { data: descendants, error: descendantsError } = await supabase.from("project_tasks")
        .select("id, status").eq("project_id", projectId).eq("owner_id", user.id).in("id", descendantIds);
      if (descendantsError) return NextResponse.json({ error: "Could not verify downstream task progress." }, { status: 500 });
      if ((descendants ?? []).some((item) => item.status === "in_progress" || item.status === "completed")) {
        return NextResponse.json({ error: "A downstream task has already started or been completed. Reset downstream work before reopening or blocking this prerequisite." }, { status: 409 });
      }
      readyDescendantsToReset = (descendants ?? []).filter((item) => item.status === "ready").map((item) => item.id);
    }
  }

  const { data: saved, error: saveError } = await supabase.from("project_tasks").update(update)
    .eq("id", taskId).eq("project_id", projectId).eq("owner_id", user.id).select("*").single();
  if (saveError || !saved) return NextResponse.json({ error: "Could not save task progress." }, { status: 500 });

  if (readyDescendantsToReset.length) await supabase.from("project_tasks").update({ status: "todo" }).in("id", readyDescendantsToReset);

  if (update.status === "completed") {
    const { data: allTasks, error: allTasksError } = await supabase.from("project_tasks").select("id, status").eq("project_id", projectId).eq("owner_id", user.id);
    if (allTasksError) return NextResponse.json({ error: "Task saved, but dependent tasks could not be refreshed." }, { status: 500 });
    const taskIds = (allTasks ?? []).map((item) => item.id);
    if (taskIds.length) {
      const { data: dependencies, error: dependencyError } = await supabase.from("project_task_dependencies").select("task_id, depends_on_task_id").in("task_id", taskIds);
      if (dependencyError) return NextResponse.json({ error: "Task saved, but dependent tasks could not be refreshed." }, { status: 500 });
      const depsByTask = new Map<string, string[]>();
      for (const dependency of dependencies ?? []) depsByTask.set(dependency.task_id, [...(depsByTask.get(dependency.task_id) ?? []), dependency.depends_on_task_id]);
      const completed = new Set((allTasks ?? []).filter((item) => item.status === "completed" || item.id === taskId).map((item) => item.id));
      const newlyReady = (allTasks ?? []).filter((item) => item.status === "todo" && (depsByTask.get(item.id)?.length ?? 0) > 0 && (depsByTask.get(item.id) ?? []).every((id) => completed.has(id)));
      if (newlyReady.length) await supabase.from("project_tasks").update({ status: "ready" }).in("id", newlyReady.map((item) => item.id));
    }
  }

  const { data: finalTasks, error: finalTasksError } = await supabase.from("project_tasks").select("id, status, phase, position").eq("project_id", projectId).eq("owner_id", user.id).order("position");
  if (finalTasksError) return NextResponse.json({ error: "Task saved, but project progress could not be recalculated." }, { status: 500 });
  const total = finalTasks?.length ?? 0;
  const completed = (finalTasks ?? []).filter((item) => item.status === "completed").length;
  const progress = total ? Math.round((completed / total) * 100) : 0;
  const activeTask = (finalTasks ?? []).find((item) => item.status !== "completed");
  const phase = activeTask?.phase ?? (total ? "Completed" : "Project discovery");
  const status = total > 0 && completed === total ? "completed" : (finalTasks ?? []).some((item) => item.status === "in_progress" || item.status === "completed") ? "building" : "planning";
  const { error: projectUpdateError } = await supabase.from("projects").update({ progress, phase, status }).eq("id", projectId).eq("owner_id", user.id);
  if (projectUpdateError) return NextResponse.json({ error: "Task saved, but project progress could not be updated." }, { status: 500 });
  await supabase.from("project_activity").insert({
    project_id: projectId,
    owner_id: user.id,
    event_type: update.status ? `task_${update.status}` : "task_updated",
    summary: update.status ? `Task ${update.status.replaceAll("_", " ")}: ${task.title}` : `Task updated: ${task.title}`,
    details: { task_id: taskId, user_reported: update.status === "completed" },
  });

  return NextResponse.json({ task: saved, progress, completedTasks: completed, totalTasks: total });
}

function getDescendantTaskIds(rootId: string, dependencies: Array<{ task_id: string; depends_on_task_id: string }>): string[] {
  const dependentsByPrerequisite = new Map<string, string[]>();
  for (const dependency of dependencies) dependentsByPrerequisite.set(dependency.depends_on_task_id, [...(dependentsByPrerequisite.get(dependency.depends_on_task_id) ?? []), dependency.task_id]);
  const visited = new Set<string>();
  const queue = [...(dependentsByPrerequisite.get(rootId) ?? [])];
  while (queue.length) {
    const id = queue.shift()!;
    if (visited.has(id)) continue;
    visited.add(id);
    queue.push(...(dependentsByPrerequisite.get(id) ?? []));
  }
  return [...visited];
}
