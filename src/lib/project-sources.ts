import mammoth from "mammoth";
import { PDFParse } from "pdf-parse";
import type { SupabaseClient } from "@supabase/supabase-js";

const MAX_TEXT_PER_FILE = 18_000;
const MAX_TOTAL_TEXT = 65_000;
const ALLOWED_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

export function redactSensitiveText(value: string): string {
  return value
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, "[REDACTED PRIVATE KEY]")
    .replace(/\b(?:sk|rk|ghp|github_pat|xox[baprs]|sb_secret|vercel)_[A-Za-z0-9_-]{16,}\b/gi, "[REDACTED TOKEN]")
    .replace(/\bsk-[A-Za-z0-9_-]{16,}\b/gi, "[REDACTED TOKEN]")
    .replace(/\bAIza[0-9A-Za-z_-]{25,}\b/g, "[REDACTED API KEY]")
    .replace(/\bAKIA[0-9A-Z]{16}\b/g, "[REDACTED ACCESS KEY]")
    .replace(/\bpostgres(?:ql)?:\/\/[^:\s]+:[^@\s]+@[^\s]+/gi, "[REDACTED DATABASE URL]")
    .replace(/(\b(?:api[_-]?key|secret|password|token|access[_-]?key)\b\s*[:=]\s*["']?)[A-Za-z0-9._~+\/-]{12,}/gi, "$1[REDACTED]")
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, "[REDACTED JWT]");
}

export async function extractProjectSources(supabase: SupabaseClient, userId: string, projectId: string) {
  const { data: files, error } = await supabase.from("project_files")
    .select("id, storage_path, file_name, mime_type, size_bytes, extracted_text, processing_status")
    .eq("project_id", projectId).eq("owner_id", userId).order("created_at", { ascending: true });
  if (error) throw new Error("Could not load project source files.");

  const textParts: string[] = [];
  const images: Array<{ data: Uint8Array; mediaType: string; name: string }> = [];
  const failures: string[] = [];
  let totalText = 0;
  let totalBytes = 0;

  for (const file of files ?? []) {
    if (totalText >= MAX_TOTAL_TEXT) { failures.push("The 65,000-character source context limit was reached; remaining files were skipped."); break; }
    totalBytes += Number(file.size_bytes);
    if (totalBytes > 60 * 1024 * 1024) {
      failures.push("Source files exceed the 60 MB total processing limit.");
      break;
    }
    const mimeType = file.mime_type || "application/octet-stream";
    const isImage = ALLOWED_IMAGE_TYPES.has(mimeType);
    if (!isImage && file.processing_status === "ready" && file.extracted_text) {
      const cached = file.extracted_text.slice(0, MAX_TOTAL_TEXT - totalText);
      textParts.push(`SOURCE: ${file.file_name}\n${cached}`);
      totalText += cached.length;
      continue;
    }
    const supported = ["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "text/plain", "text/markdown", "application/json", "application/yaml", "text/yaml", "text/x-yaml", "application/javascript", "text/javascript", "text/typescript"].includes(mimeType) || ALLOWED_IMAGE_TYPES.has(mimeType);
    if (!supported) {
      failures.push(`${file.file_name}: unsupported file type`);
      await supabase.from("project_files").update({ processing_status: "failed", processing_error: "Unsupported file type." }).eq("id", file.id).eq("project_id", projectId).eq("owner_id", userId);
      continue;
    }
    await supabase.from("project_files").update({ processing_status: "processing", processing_error: null }).eq("id", file.id).eq("project_id", projectId).eq("owner_id", userId);

    const { data: blob, error: downloadError } = await supabase.storage.from("project-assets").download(file.storage_path);
    if (downloadError || !blob) {
      failures.push(`${file.file_name}: could not be downloaded from private storage`);
      await supabase.from("project_files").update({ processing_status: "failed", processing_error: "Could not download the private source file." }).eq("id", file.id).eq("project_id", projectId).eq("owner_id", userId);
      continue;
    }

    const bytes = new Uint8Array(await blob.arrayBuffer());
    try {
      if (ALLOWED_IMAGE_TYPES.has(mimeType)) {
        if (bytes.byteLength > 5 * 1024 * 1024) {
          failures.push(`${file.file_name}: image exceeds the 5 MB analysis limit`);
          await supabase.from("project_files").update({ processing_status: "failed", processing_error: "Image exceeds the 5 MB analysis limit." }).eq("id", file.id).eq("project_id", projectId).eq("owner_id", userId);
          continue;
        }
        if (images.length < 4) images.push({ data: bytes, mediaType: mimeType, name: file.file_name });
        else failures.push(`${file.file_name}: only the first four images are included in AI analysis`);
        await supabase.from("project_files").update({ processing_status: "ready", processing_error: null }).eq("id", file.id).eq("project_id", projectId).eq("owner_id", userId);
        continue;
      }
      let extracted = "";
      if (mimeType === "application/pdf") {
        const parser = new PDFParse({ data: bytes });
        try { extracted = (await parser.getText()).text; } finally { await parser.destroy(); }
      } else if (mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
        extracted = (await mammoth.extractRawText({ buffer: Buffer.from(bytes) })).value;
      } else {
        extracted = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      }
      const trimmed = redactSensitiveText(extracted.replace(/\u0000/g, "").trim()).slice(0, MAX_TEXT_PER_FILE);
      if (!trimmed) {
        failures.push(`${file.file_name}: no readable text found`);
        await supabase.from("project_files").update({ processing_status: "failed", processing_error: "No readable text was found in this file." }).eq("id", file.id).eq("project_id", projectId).eq("owner_id", userId);
        continue;
      }
      const bounded = trimmed.slice(0, MAX_TOTAL_TEXT - totalText);
      textParts.push(`SOURCE: ${file.file_name}\n${bounded}`);
      totalText += bounded.length;
      await supabase.from("project_files").update({ extracted_text: bounded, processing_status: "ready", processing_error: null })
        .eq("id", file.id).eq("project_id", projectId).eq("owner_id", userId);
    } catch {
      failures.push(`${file.file_name}: could not extract readable content`);
      await supabase.from("project_files").update({ processing_status: "failed", processing_error: "Could not extract readable content from this file." })
        .eq("id", file.id).eq("project_id", projectId).eq("owner_id", userId);
    }
  }
  return { text: textParts.join("\n\n"), images, failures };
}
