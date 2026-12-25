import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

type RouteContext = { params: Promise<{ projectId: string; fileId: string }> };

export async function DELETE(_request: Request, { params }: RouteContext) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });
  const { projectId, fileId } = await params;

  const { data: lockAcquired, error: lockError } = await supabase.rpc("acquire_project_generation_lock", { p_project_id: projectId, p_operation: "upload" });
  if (lockError) return NextResponse.json({ error: "Source file updates are temporarily unavailable." }, { status: 503 });
  if (!lockAcquired) return NextResponse.json({ error: "This project is busy with another operation. Retry shortly." }, { status: 409 });

  try {
    const { data: source, error: lookupError } = await supabase.from("project_files")
      .select("id, storage_path").eq("id", fileId).eq("project_id", projectId).eq("owner_id", user.id).single();
    if (lookupError || !source) return NextResponse.json({ error: "Source file not found." }, { status: 404 });

    const { data: project } = await supabase.from("projects").select("id, archived_at")
      .eq("id", projectId).eq("owner_id", user.id).single();
    if (!project || project.archived_at) return NextResponse.json({ error: "Project not found or archived." }, { status: 409 });
    const { data: tasks } = await supabase.from("project_tasks").select("id").eq("project_id", projectId).limit(1);
    if (tasks?.length) return NextResponse.json({ error: "Project inputs are locked after roadmap generation." }, { status: 409 });

    // Remove the object first. If Storage fails, keep its database row so the user can retry.
    // Removing an already-missing object is safe; the subsequent DB delete completes cleanup.
    const { error: storageError } = await supabase.storage.from("project-assets").remove([source.storage_path]);
    if (storageError) return NextResponse.json({ error: "The stored file could not be removed. Its record was kept so you can retry." }, { status: 502 });

    const { data, error } = await supabase.rpc("remove_project_source_file", { p_project_id: projectId, p_file_id: fileId });
    if (error || !data) {
      const reason = error?.message ?? "Source file could not be removed.";
      const conflict = /locked after roadmap|busy|archived|active upload lock/i.test(reason);
      const missing = /not found/i.test(reason);
      return NextResponse.json({ error: conflict || missing ? reason : "Source file could not be removed." }, { status: conflict ? 409 : missing ? 404 : 500 });
    }

    return NextResponse.json({ deleted: true, contextVersion: data.context_version, storageCleanupPending: false });
  } finally {
    await supabase.rpc("release_project_generation_lock", { p_project_id: projectId });
  }
}
