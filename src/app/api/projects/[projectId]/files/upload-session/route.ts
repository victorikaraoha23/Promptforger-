import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

type RouteContext = { params: Promise<{ projectId: string }> };
const MAX_FILE_SIZE = 25 * 1024 * 1024;
const MIME_TYPES: Record<string, string> = {
  pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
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
  const input = await request.json().catch(() => null) as { fileName?: string; sizeBytes?: number } | null;
  const fileName = typeof input?.fileName === "string" ? input.fileName : "";
  const sizeBytes = Number(input?.sizeBytes);
  const extension = fileName.split(".").pop()?.toLowerCase() ?? "";
  const contentType = MIME_TYPES[extension];
  if (!fileName || fileName.length > 255 || !contentType) return NextResponse.json({ error: "This file name or type is not supported." }, { status: 415 });
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes <= 0 || sizeBytes > MAX_FILE_SIZE) return NextResponse.json({ error: "File must be between 1 byte and 25 MB." }, { status: 400 });

  const { data: lockAcquired, error: lockError } = await supabase.rpc("acquire_project_generation_lock", { p_project_id: projectId, p_operation: "upload" });
  if (lockError) return NextResponse.json({ error: "Source uploads are temporarily unavailable." }, { status: 503 });
  if (!lockAcquired) return NextResponse.json({ error: "This project is busy with another operation. Retry shortly." }, { status: 409 });

  let keepLock = false;
  try {
    const { data: project, error: projectError } = await supabase.from("projects").select("id, archived_at")
      .eq("id", projectId).eq("owner_id", user.id).single();
    if (projectError || !project) return NextResponse.json({ error: "Project not found." }, { status: 404 });
    if (project.archived_at) return NextResponse.json({ error: "Restore this project before adding source files." }, { status: 409 });

    const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, "-").slice(-120);
    const storagePath = `${user.id}/${projectId}/${crypto.randomUUID()}-${safeName}`;
    const { data, error } = await supabase.storage.from("project-assets").createSignedUploadUrl(storagePath, { upsert: false });
    if (error || !data) return NextResponse.json({ error: "A secure upload session could not be created." }, { status: 502 });
    keepLock = true;
    return NextResponse.json({ storagePath, token: data.token, mimeType: contentType, sizeBytes }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "A secure upload session could not be created." }, { status: 500 });
  } finally {
    if (!keepLock) await supabase.rpc("release_project_generation_lock", { p_project_id: projectId });
  }
}

export async function DELETE(request: Request, { params }: RouteContext) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });
  const { projectId } = await params;
  const input = await request.json().catch(() => null) as { storagePath?: string } | null;
  const storagePath = typeof input?.storagePath === "string" ? input.storagePath : "";
  if (!storagePath.startsWith(`${user.id}/${projectId}/`) || storagePath.length > 512) return NextResponse.json({ error: "Invalid source file location." }, { status: 400 });

  const { data: lock } = await supabase.from("project_generation_locks").select("project_id")
    .eq("project_id", projectId).eq("owner_id", user.id).eq("operation", "upload")
    .gt("expires_at", new Date().toISOString()).maybeSingle();
  if (!lock) return NextResponse.json({ error: "The upload session has expired." }, { status: 409 });
  const { data: registered } = await supabase.from("project_files").select("id")
    .eq("project_id", projectId).eq("owner_id", user.id).eq("storage_path", storagePath).maybeSingle();
  if (registered) return NextResponse.json({ error: "This file is already attached to the project." }, { status: 409 });
  const { error } = await supabase.storage.from("project-assets").remove([storagePath]);
  await supabase.rpc("release_project_generation_lock", { p_project_id: projectId });
  if (error) return NextResponse.json({ error: "The incomplete upload could not be cleaned up." }, { status: 502 });
  return NextResponse.json({ cancelled: true });
}
