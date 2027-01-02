import assert from "node:assert/strict";
import { test } from "node:test";
import { NoObjectGeneratedError } from "ai";
import { z } from "zod";
import { generateStructuredObject } from "./structured-output.ts";

const schema = z.object({ answer: z.string().min(1) });
const validResult = {
  output: { answer: "works" },
  usage: { inputTokens: 12, outputTokens: 7 },
};

function invalidStructuredOutputError() {
  // Construct the SDK error so its private marker symbols are initialized.
  return new NoObjectGeneratedError({
    response: { id: "test-response", timestamp: new Date(), modelId: "test/model" },
    usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
    finishReason: "stop",
  });
}

function generationStub(implementation) {
  const calls = [];
  const generate = async (options) => {
    calls.push(options);
    return implementation(options, calls.length);
  };
  return { generate, calls };
}

function input(generate, extra = {}) {
  return {
    model: "test/model",
    schema,
    instructions: "Return an object.",
    content: [{ type: "text", text: "Question" }],
    maxOutputTokens: 1000,
    generate,
    ...extra,
  };
}

test("recovers once after invalid structured output and returns the valid result", async () => {
  const stub = generationStub(async (_options, call) => {
    if (call === 1) throw invalidStructuredOutputError();
    return validResult;
  });

  const result = await generateStructuredObject(input(stub.generate));

  assert.deepEqual(result.output, validResult.output);
  assert.equal(stub.calls.length, 2);
  assert.match(stub.calls[1].messages[0].content[0].text, /RESPONSE RECOVERY/);
  assert.equal(stub.calls[1].maxOutputTokens, 1350);
});

test("does not make a third attempt when the recovery response is invalid", async () => {
  const error = invalidStructuredOutputError();
  const stub = generationStub(async () => { throw error; });

  await assert.rejects(generateStructuredObject(input(stub.generate)), (caught) => caught === error);
  assert.equal(stub.calls.length, 2);
});

test("does not retry authentication, billing, or rate-limit failures", async (t) => {
  for (const message of ["Unauthorized: invalid API key", "Billing quota exceeded", "Rate limit exceeded"]) {
    await t.test(message, async () => {
      const stub = generationStub(async () => { throw new Error(message); });
      await assert.rejects(generateStructuredObject(input(stub.generate)), new RegExp(message));
      assert.equal(stub.calls.length, 1);
    });
  }
});

test("preserves image and file parts unchanged during the recovery attempt", async () => {
  const image = new Uint8Array([1, 2, 3]);
  const file = new Uint8Array([4, 5, 6]);
  const originalParts = [
    { type: "text", text: "Question" },
    { type: "image", image, mediaType: "image/png" },
    { type: "file", data: file, mediaType: "application/pdf" },
  ];
  const stub = generationStub(async (_options, call) => {
    if (call === 1) throw invalidStructuredOutputError();
    return validResult;
  });

  await generateStructuredObject(input(stub.generate, { content: originalParts }));

  const retryParts = stub.calls[1].messages[0].content;
  assert.equal(retryParts[1], originalParts[1]);
  assert.equal(retryParts[2], originalParts[2]);
  assert.equal(retryParts[1].image, image);
  assert.equal(retryParts[2].data, file);
});

test("uses one shared deadline instead of resetting the full timeout for a retry", async () => {
  const stub = generationStub(async (_options, call) => {
    if (call === 1) {
      await new Promise((resolve) => setTimeout(resolve, 140));
      throw invalidStructuredOutputError();
    }
    await new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, 500);
      _options.abortSignal.addEventListener("abort", () => {
        clearTimeout(timer);
        reject(_options.abortSignal.reason);
      }, { once: true });
    });
    return validResult;
  });
  const startedAt = Date.now();

  await assert.rejects(generateStructuredObject(input(stub.generate, { timeoutMs: 200 })));

  const elapsed = Date.now() - startedAt;
  assert.equal(stub.calls.length, 2);
  assert.ok(elapsed < 260, `generation exceeded shared deadline: ${elapsed}ms`);
  assert.equal(stub.calls[1].abortSignal.aborted, true);
});


test("retries once with strict validation feedback before returning structured output", async () => {
  const strict = z.object({ answer: z.string().min(1).max(8) });
  const stub = generationStub(async (_options, call) => ({
    output: { answer: call === 1 ? "this answer is too long" : "fixed" },
    usage: { inputTokens: 4, outputTokens: 3 },
  }));

  const result = await generateStructuredObject(input(stub.generate, { validationSchema: strict }));

  assert.deepEqual(result.output, { answer: "fixed" });
  assert.equal(stub.calls.length, 2);
  assert.match(stub.calls[1].messages[0].content[0].text, /answer: Too big/);
});

test("does not exceed the single strict-validation recovery attempt", async () => {
  const strict = z.object({ answer: z.string().min(1).max(4) });
  const stub = generationStub(async () => ({ output: { answer: "still too long" }, usage: { inputTokens: 1, outputTokens: 1 } }));

  await assert.rejects(generateStructuredObject(input(stub.generate, { validationSchema: strict })), z.ZodError);
  assert.equal(stub.calls.length, 2);
});
