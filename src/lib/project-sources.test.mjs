import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// Mirrors the Node runtime setup used before dynamically importing pdf-parse.
test("PDF.js can load in the server runtime with explicit canvas globals", async () => {
  const canvas = await import("@napi-rs/canvas");
  globalThis.DOMMatrix ??= canvas.DOMMatrix;
  globalThis.ImageData ??= canvas.ImageData;
  globalThis.Path2D ??= canvas.Path2D;
  const { PDFParse } = await import("pdf-parse");
  assert.equal(typeof PDFParse, "function");
});


test("AI API route dependencies do not eagerly import PDF.js", async () => {
  const source = await readFile(new URL("./project-sources.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, /^(?:import|export)\s+.*from [\"'](?:pdf-parse|mammoth)[\"']/m);
  assert.match(source, /await import\([\"']pdf-parse[\"']\)/);
});
