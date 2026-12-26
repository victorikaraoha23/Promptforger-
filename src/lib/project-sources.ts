import type { SupabaseClient } from "@supabase/supabase-js";
import { redactSensitiveText } from "./security/redact";

const MAX_TEXT_PER_FILE = 18_000;
const MAX_TOTAL_TEXT = 65_000;
const ALLOWED_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

export { redactSensitiveText };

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
        // pdf-parse bundles PDF.js, which reads browser globals (including DOMMatrix)
        // during module evaluation. Load it only inside this guarded extraction path so
        // importing an AI API route never crashes the entire route in the Node runtime.
        const canvas = await import("@napi-rs/canvas");
        const runtime = globalThis as unknown as Record<string, unknown>;
        runtime.DOMMatrix ??= canvas.DOMMatrix;
        runtime.ImageData ??= canvas.ImageData;
        runtime.Path2D ??= canvas.Path2D;
        const { PDFParse } = await import("pdf-parse");
        const parser = new PDFParse({ data: bytes });
        try { extracted = (await parser.getText()).text; } finally { await parser.destroy(); }
      } else if (mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
        const mammoth = await import("mammoth");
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
