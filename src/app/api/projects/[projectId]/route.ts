import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

type RouteContext = { params: Promise<{ projectId: string }> };
const updateSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  description: z.string().max(12000).optional(),
  archived: z.boolean().optional(),
});

export async function PATCH(request: Request, { params }: RouteContext) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });
  const parsed = updateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || Object.keys(parsed.data).length === 0) return NextResponse.json({ error: "No valid project changes were supplied." }, { status: 400 });

  const { projectId } = await params;
  const { data: lockAcquired, error: lockError } = await supabase.rpc("acquire_project_generation_lock", { p_project_id: projectId, p_operation: "project_update" });
  if (lockError) return NextResponse.json({ error: "Project updates are temporarily unavailable. Apply the latest database migration and retry." }, { status: 503 });
  if (!lockAcquired) return NextResponse.json({ error: "This project is busy with another operation. Retry shortly." }, { status: 409 });

  try {
  const update: { name?: string; description?: string; archived_at?: string | null; status?: string } = {};
  if (parsed.data.name !== undefined) update.name = parsed.data.name;
  if (parsed.data.description !== undefined) update.description = parsed.data.description;
  if (parsed.data.archived !== undefined) {
    const { data: existing } = await supabase.from("projects").select("progress").eq("id", projectId).eq("owner_id", user.id).single();
    update.archived_at = parsed.data.archived ? new Date().toISOString() : null;
    update.status = parsed.data.archived ? "archived" : existing?.progress === 100 ? "completed" : (existing?.progress ?? 0) > 0 ? "building" : "planning";
  }

  const { data: project, error } = await supabase.from("projects").update(update)
    .eq("id", projectId).eq("owner_id", user.id)
    .select("id, name, description, stack, progress, phase, source, github_url, archived_at, updated_at").single();
  if (error || !project) {
    const reason = error?.message ?? "Project could not be updated.";
    const conflict = /locked after roadmap|active project update lock|another operation/i.test(reason);
    return NextResponse.json({ error: conflict ? reason : "Project could not be updated." }, { status: conflict ? 409 : 404 });
  }

  await supabase.from("project_activity").insert({
    project_id: projectId, owner_id: user.id,
    event_type: parsed.data.archived === undefined ? "project_updated" : parsed.data.archived ? "project_archived" : "project_restored",
    summary: parsed.data.archived === undefined ? "Project details updated" : parsed.data.archived ? "Project archived" : "Project restored",
    details: { name: project.name },
  });
  return NextResponse.json({ project });
  } finally {
    await supabase.rpc("release_project_generation_lock", { p_project_id: projectId });
  }
}

export async function DELETE(_request: Request, { params }: RouteContext) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });

  const { projectId } = await params;
  const { data: lockAcquired, error: lockError } = await supabase.rpc("acquire_project_generation_lock", { p_project_id: projectId, p_operation: "delete" });
  if (lockError) return NextResponse.json({ error: "Project deletion is temporarily unavailable. Apply the latest database migration and retry." }, { status: 503 });
  if (!lockAcquired) return NextResponse.json({ error: "This project is busy with another operation. Retry deletion shortly." }, { status: 409 });

  try {
    const { data: project, error: projectError } = await supabase.from("projects")
      .select("id, archived_at").eq("id", projectId).eq("owner_id", user.id).single();
    if (projectError || !project) return NextResponse.json({ error: "Project not found." }, { status: 404 });

    // Archive first while holding the project lock. Uploads and planning cannot start
    // while storage cleanup runs, and the folder scan catches objects without rows.
    const { error: archiveError } = await supabase.from("projects").update({ archived_at: new Date().toISOString(), status: "archived" })
      .eq("id", projectId).eq("owner_id", user.id);
    if (archiveError) return NextResponse.json({ error: "Project could not be prepared for deletion." }, { status: 500 });

    const folder = user.id + "/" + projectId;
    const paths: string[] = [];
    for (let offset = 0; ; offset += 100) {
      const { data: objects, error: listError } = await supabase.storage.from("project-assets").list(folder, { limit: 100, offset });
      if (listError) return NextResponse.json({ error: "Could not list every project file. The project was kept archived; restore it after resolving storage access." }, { status: 502 });
      for (const object of objects ?? []) {
        if (object.name && object.name !== ".emptyFolderPlaceholder") paths.push(folder + "/" + object.name);
      }
      if (!objects || objects.length < 100) break;
    }

    for (let index = 0; index < paths.length; index += 100) {
      const { error: storageError } = await supabase.storage.from("project-assets").remove(paths.slice(index, index + 100));
      if (storageError) return NextResponse.json({ error: "Project files could not be removed. The project was kept archived; restore it after resolving storage access." }, { status: 502 });
    }

    const { error: deleteError } = await supabase.from("projects").delete().eq("id", projectId).eq("owner_id", user.id);
    if (deleteError) return NextResponse.json({ error: "Project data could not be deleted after file cleanup." }, { status: 500 });
    return NextResponse.json({ deleted: true });
  } finally {
    await supabase.rpc("release_project_generation_lock", { p_project_id: projectId });
  }
}
