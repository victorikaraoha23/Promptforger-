import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

type RouteContext = { params: Promise<{ projectId: string }> };
const MAX_FILE_SIZE = 25 * 1024 * 1024;
const MIME_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain", md: "text/markdown", markdown: "text/markdown", json: "application/json",
  yaml: "application/yaml", yml: "application/yaml", ts: "text/typescript", tsx: "text/typescript",
  js: "application/javascript", jsx: "application/javascript", py: "text/plain",
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp",
};

export async function POST(request: Request, { params }: RouteContext) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });

  const { projectId } = await params;
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Choose a file to upload." }, { status: 400 });
  if (file.size <= 0 || file.size > MAX_FILE_SIZE) return NextResponse.json({ error: "File must be between 1 byte and 25 MB." }, { status: 400 });
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  const contentType = MIME_TYPES[extension];
  if (!contentType) return NextResponse.json({ error: "This file type is not supported." }, { status: 415 });

  const { data: lockAcquired, error: lockError } = await supabase.rpc("acquire_project_generation_lock", { p_project_id: projectId, p_operation: "upload" });
  if (lockError) return NextResponse.json({ error: "Source uploads are temporarily unavailable." }, { status: 503 });
  if (!lockAcquired) return NextResponse.json({ error: "This project is busy with another operation. Retry shortly." }, { status: 409 });

  let storagePath: string | null = null;
  try {
    const { data: project, error: projectError } = await supabase.from("projects").select("id, archived_at")
      .eq("id", projectId).eq("owner_id", user.id).single();
    if (projectError || !project) return NextResponse.json({ error: "Project not found." }, { status: 404 });
    if (project.archived_at) return NextResponse.json({ error: "Restore this project before adding source files." }, { status: 409 });

    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "-").slice(-120);
    storagePath = `${user.id}/${projectId}/${crypto.randomUUID()}-${safeName}`;
    const { error: uploadError } = await supabase.storage.from("project-assets").upload(storagePath, file, { upsert: false, contentType });
    if (uploadError) return NextResponse.json({ error: "The source file could not be uploaded." }, { status: 502 });

    const { data, error: recordError } = await supabase.rpc("record_project_source_file", {
      p_project_id: projectId, p_storage_path: storagePath, p_file_name: file.name,
      p_mime_type: contentType, p_size_bytes: file.size,
    });
    if (recordError || !data) {
      const { error: rollbackError } = await supabase.storage.from("project-assets").remove([storagePath]);
      if (!rollbackError) storagePath = null;
      const conflict = /locked after roadmap|busy|archived|active upload lock/i.test(recordError?.message ?? "");
      return NextResponse.json({ error: conflict ? recordError?.message : "The source record could not be saved. The uploaded object was rolled back." }, { status: conflict ? 409 : 500 });
    }
    storagePath = null;
    return NextResponse.json({ file: data.file, contextVersion: data.context_version }, { status: 201 });
  } finally {
    if (storagePath) await supabase.storage.from("project-assets").remove([storagePath]);
    await supabase.rpc("release_project_generation_lock", { p_project_id: projectId });
  }
}
