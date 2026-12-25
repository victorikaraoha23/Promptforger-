import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

type RouteContext = { params: Promise<{ projectId: string; fileId: string }> };

export async function DELETE(_request: Request, { params }: RouteContext) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });

  const { projectId, fileId } = await params;
  const { data: lockAcquired, error: lockError } = await supabase.rpc("acquire_project_generation_lock", { p_project_id: projectId });
  if (lockError) return NextResponse.json({ error: "Source file updates are temporarily unavailable. Apply the latest database migration and retry." }, { status: 503 });
  if (!lockAcquired) return NextResponse.json({ error: "This project is busy with another operation. Retry shortly." }, { status: 409 });

  try {
  const { data: project } = await supabase.from("projects").select("archived_at")
    .eq("id", projectId).eq("owner_id", user.id).single();
  if (!project) return NextResponse.json({ error: "Project not found." }, { status: 404 });
  if (project.archived_at) return NextResponse.json({ error: "Restore this project before changing its source files." }, { status: 409 });

  const { data: file, error: fileError } = await supabase.from("project_files").select("storage_path, file_name")
    .eq("id", fileId).eq("project_id", projectId).eq("owner_id", user.id).single();
  if (fileError || !file) return NextResponse.json({ error: "Source file not found." }, { status: 404 });

  const { error: storageError } = await supabase.storage.from("project-assets").remove([file.storage_path]);
  if (storageError) return NextResponse.json({ error: "The stored file could not be removed." }, { status: 502 });
  const { error: deleteError } = await supabase.from("project_files").delete()
    .eq("id", fileId).eq("project_id", projectId).eq("owner_id", user.id);
  if (deleteError) return NextResponse.json({ error: "The file record could not be removed." }, { status: 500 });

  await supabase.from("project_activity").insert({
    project_id: projectId, owner_id: user.id, event_type: "source_file_removed",
    summary: "Source file removed", details: { file_name: file.file_name },
  });
  return NextResponse.json({ deleted: true });
  } finally {
    await supabase.rpc("release_project_generation_lock", { p_project_id: projectId });
  }
}
