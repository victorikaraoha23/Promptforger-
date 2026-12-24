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
  if (error || !project) return NextResponse.json({ error: "Project could not be updated." }, { status: 404 });

  await supabase.from("project_activity").insert({
    project_id: projectId, owner_id: user.id,
    event_type: parsed.data.archived === undefined ? "project_updated" : parsed.data.archived ? "project_archived" : "project_restored",
    summary: parsed.data.archived === undefined ? "Project details updated" : parsed.data.archived ? "Project archived" : "Project restored",
    details: { name: project.name },
  });
  return NextResponse.json({ project });
}

export async function DELETE(_request: Request, { params }: RouteContext) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });

  const { projectId } = await params;
  const { data: project } = await supabase.from("projects").select("id").eq("id", projectId).eq("owner_id", user.id).single();
  if (!project) return NextResponse.json({ error: "Project not found." }, { status: 404 });

  const { data: files, error: filesError } = await supabase.from("project_files")
    .select("storage_path").eq("project_id", projectId).eq("owner_id", user.id);
  if (filesError) return NextResponse.json({ error: "Could not prepare project file cleanup." }, { status: 500 });

  const paths = (files ?? []).map((file) => file.storage_path);
  for (let index = 0; index < paths.length; index += 100) {
    const { error } = await supabase.storage.from("project-assets").remove(paths.slice(index, index + 100));
    if (error) return NextResponse.json({ error: "Project files could not be removed. The project was kept." }, { status: 502 });
  }

  const { error: deleteError } = await supabase.from("projects").delete().eq("id", projectId).eq("owner_id", user.id);
  if (deleteError) return NextResponse.json({ error: "Project data could not be deleted." }, { status: 500 });
  return NextResponse.json({ deleted: true });
}
