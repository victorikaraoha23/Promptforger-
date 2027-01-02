import test from "node:test";
import assert from "node:assert/strict";
import { getAIErrorMessage } from "./errors.ts";

test("AI errors are mapped to actionable and non-sensitive user messages", () => {
  const original = console.error;
  console.error = () => {};
  try {
    assert.match(getAIErrorMessage(Object.assign(new Error("unauthorized"), { name: "GatewayAuthenticationError", statusCode: 401 }), "consultation"), /could not authenticate/i);
    assert.match(getAIErrorMessage(Object.assign(new Error("credit balance exhausted"), { statusCode: 402 }), "planning"), /credit or spending limit/i);
    assert.match(getAIErrorMessage(Object.assign(new Error("schema pattern mismatch"), { name: "TypeValidationError" }), "planning"), /invalid structured response/i);
    const longOutputError = getAIErrorMessage(Object.assign(new Error("No object generated"), { name: "NoObjectGeneratedError", finishReason: "length" }), "planning");
    assert.match(longOutputError, /too long to finish/i);
    assert.doesNotMatch(longOutputError, /automatic retry/i);
    const impactValidationError = getAIErrorMessage(Object.assign(new Error("schema validation failed"), { name: "ZodError" }), "change-impact");
    assert.match(impactValidationError, /invalid structured response/i);
    assert.doesNotMatch(impactValidationError, /automatic retry/i);
    assert.match(getAIErrorMessage(new Error("internal secret-bearing error"), "consultation"), /project was not changed/i);
    assert.match(getAIErrorMessage(new Error("provider unavailable"), "change-impact"), /impact assessment could not be completed/i);
    const approvalError = getAIErrorMessage(Object.assign(new Error("schema validation failed"), { name: "TypeValidationError" }), "change-approval");
    assert.match(approvalError, /valid change package/i);
    assert.match(approvalError, /were not changed/i);
    assert.doesNotMatch(approvalError, /automatic retry/i);
  } finally {
    console.error = original;
  }
});
