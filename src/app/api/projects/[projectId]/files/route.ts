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
  const input = await request.json().catch(() => null) as { storagePath?: string; fileName?: string; mimeType?: string; sizeBytes?: number } | null;
  const fileName = typeof input?.fileName === "string" ? input.fileName : "";
  const storagePath = typeof input?.storagePath === "string" ? input.storagePath : "";
  const sizeBytes = Number(input?.sizeBytes);
  const extension = fileName.split(".").pop()?.toLowerCase() ?? "";
  const contentType = MIME_TYPES[extension];
  if (!fileName || fileName.length > 255 || !contentType || input?.mimeType !== contentType) {
    return NextResponse.json({ error: "This file name or type is not supported." }, { status: 415 });
  }
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes <= 0 || sizeBytes > MAX_FILE_SIZE) {
    return NextResponse.json({ error: "File must be between 1 byte and 25 MB." }, { status: 400 });
  }
  if (!storagePath.startsWith(`${user.id}/${projectId}/`) || storagePath.length > 512) {
    return NextResponse.json({ error: "Invalid source file location." }, { status: 400 });
  }

  const { data: lock } = await supabase.from("project_generation_locks").select("project_id")
    .eq("project_id", projectId).eq("owner_id", user.id).eq("operation", "upload")
    .gt("expires_at", new Date().toISOString()).maybeSingle();
  if (!lock) return NextResponse.json({ error: "The upload session has expired. Start the upload again." }, { status: 409 });

  try {
    const { data: project, error: projectError } = await supabase.from("projects").select("id, archived_at")
      .eq("id", projectId).eq("owner_id", user.id).single();
    if (projectError || !project) return NextResponse.json({ error: "Project not found." }, { status: 404 });
    if (project.archived_at) return NextResponse.json({ error: "Restore this project before adding source files." }, { status: 409 });

    const { data, error: recordError } = await supabase.rpc("record_project_source_file", {
      p_project_id: projectId, p_storage_path: storagePath, p_file_name: fileName,
      p_mime_type: contentType, p_size_bytes: sizeBytes,
    });
    if (recordError || !data) {
      const { error: cleanupError } = await supabase.storage.from("project-assets").remove([storagePath]);
      const conflict = /locked after roadmap|busy|archived|active upload lock/i.test(recordError?.message ?? "");
      return NextResponse.json({ error: cleanupError ? "The source record failed and its uploaded object still needs cleanup." : conflict ? recordError?.message : "The source record could not be saved; the uploaded object was removed." }, { status: cleanupError ? 502 : conflict ? 409 : 500 });
    }
    return NextResponse.json({ file: data.file, contextVersion: data.context_version }, { status: 201 });
  } finally {
    await supabase.rpc("release_project_generation_lock", { p_project_id: projectId });
  }
}
