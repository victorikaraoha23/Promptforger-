import assert from "node:assert/strict";
import test from "node:test";
import { getSafeAuthDestination, resolveAuthCallback } from "./callback-destination.ts";

const origin = "https://promptforger-alpha.vercel.app";

test("preserves valid internal paths and query strings", () => {
  assert.equal(getSafeAuthDestination("/app?tab=plan", origin), `${origin}/app?tab=plan`);
});

test("falls back to the workspace for external and protocol-relative destinations", () => {
  assert.equal(getSafeAuthDestination("https://attacker.example", origin), `${origin}/app`);
  assert.equal(getSafeAuthDestination("//attacker.example", origin), `${origin}/app`);
});

test("rejects control characters that URL parsing could normalize into an external URL", () => {
  assert.equal(getSafeAuthDestination("/\t/attacker.example", origin), `${origin}/app`);
  assert.equal(getSafeAuthDestination("/\n/attacker.example", origin), `${origin}/app`);
});

test("rejects backslash-based and credential-bearing destinations", () => {
  assert.equal(getSafeAuthDestination("\\\\attacker.example", origin), `${origin}/app`);
  assert.equal(getSafeAuthDestination("//user:pass@attacker.example", origin), `${origin}/app`);
});


test("successful mocked authentication cannot redirect to an external URL", async () => {
  let exchanges = 0;
  const result = await resolveAuthCallback({
    next: "/\t/attacker.example",
    origin,
    authenticate: async () => { exchanges += 1; return { error: null }; },
  });
  assert.equal(exchanges, 1);
  assert.deepEqual(result, { status: "success", destination: `${origin}/app` });
});

test("failed mocked authentication never produces a destination", async () => {
  const result = await resolveAuthCallback({
    next: "/app",
    origin,
    authenticate: async () => ({ error: { code: "otp_expired" } }),
  });
  assert.deepEqual(result, { status: "error", code: "otp_expired" });
});
