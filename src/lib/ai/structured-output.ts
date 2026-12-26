import { generateText, NoObjectGeneratedError, Output } from "ai";
import { z } from "zod";

type MessagePart =
  | { type: "text"; text: string }
  | { type: "image"; image: Uint8Array; mediaType: string }
  | { type: "file"; data: Uint8Array; mediaType: string };

type StructuredGenerationInput<T> = {
  model: string;
  schema: z.ZodType<T>;
  instructions: string;
  content: MessagePart[];
  maxOutputTokens: number;
  /** Test seam; production callers use the AI SDK implementation. */
  generate?: typeof generateText;
  /** Overall generation budget, shared by the initial attempt and recovery. */
  timeoutMs?: number;
};

const DEFAULT_GENERATION_BUDGET_MS = 100_000;
const MAX_ATTEMPT_TIMEOUT_MS = 90_000;

/**
 * Structured output is not reliable enough to trust a single provider response.
 * Retry only provider parse failures once, within one shared request deadline.
 * Keep raw model output out of logs and user-facing errors.
 */
export async function generateStructuredObject<T>(input: StructuredGenerationInput<T>): Promise<{
  output: T;
  usage: { inputTokens: number | null; outputTokens: number | null };
}> {
  const deadline = Date.now() + (input.timeoutMs ?? DEFAULT_GENERATION_BUDGET_MS);
  const runGeneration = input.generate ?? generateText;
  let lastError: unknown;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      throw lastError instanceof Error
        ? lastError
        : new Error("Structured AI generation exceeded its time budget.");
    }

    try {
      const retryInstruction = attempt === 0
        ? ""
        : "\n\nRESPONSE RECOVERY: Your previous response did not satisfy the required JSON structure. Return one complete object only. Do not use markdown fences, comments, trailing commas, explanations outside JSON, or omit required fields. Keep every field concise and ensure the object is complete before finishing.";
      const content = input.content.map((part) => part.type === "text"
        ? { ...part, text: part.text + retryInstruction }
        : part);
      const result = await runGeneration({
        model: input.model,
        instructions: input.instructions,
        messages: [{ role: "user", content }],
        output: Output.object({ schema: input.schema }),
        maxOutputTokens: attempt === 0 ? input.maxOutputTokens : Math.ceil(input.maxOutputTokens * 1.35),
        maxRetries: 1,
        abortSignal: AbortSignal.timeout(Math.min(MAX_ATTEMPT_TIMEOUT_MS, remainingMs)),
      });

      if (!result.output) throw new Error("The model returned no structured output.");
      const output = input.schema.parse(result.output);
      return {
        output,
        usage: {
          inputTokens: result.usage.inputTokens ?? null,
          outputTokens: result.usage.outputTokens ?? null,
        },
      };
    } catch (error) {
      lastError = error;
      if (attempt === 0 && NoObjectGeneratedError.isInstance(error)) continue;
      throw error;
    }
  }

  throw lastError instanceof Error ? lastError : new Error("Structured AI generation failed.");
}
