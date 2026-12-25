import assert from "node:assert/strict";
import test from "node:test";
import { getAuthErrorMessage } from "./errors.ts";

test("maps common Supabase auth failures to actionable messages", () => {
  assert.match(getAuthErrorMessage("email_not_confirmed"), /resend/i);
  assert.match(getAuthErrorMessage("invalid_credentials"), /email or password/i);
  assert.match(getAuthErrorMessage("otp_expired"), /latest link/i);
  assert.match(getAuthErrorMessage("over_email_send_rate_limit"), /few minutes/i);
  assert.match(getAuthErrorMessage("auth_configuration_error"), /temporarily unavailable/i);
  assert.match(getAuthErrorMessage("network_error"), /check your connection/i);
});

test("preserves a safe provider message for unknown errors", () => {
  assert.equal(getAuthErrorMessage("unexpected", "Provider unavailable"), "Provider unavailable");
});
