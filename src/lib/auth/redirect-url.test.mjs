import assert from "node:assert/strict";
import test from "node:test";
import { getAuthRedirectUrl } from "./redirect-url.ts";

test("uses the configured canonical origin instead of the browser origin", () => {
  process.env.NEXT_PUBLIC_SITE_URL = "https://promptforger-alpha.vercel.app/";
  assert.equal(
    getAuthRedirectUrl("/auth/callback?next=/app", "http://localhost:3000"),
    "https://promptforger-alpha.vercel.app/auth/callback?next=/app",
  );
  delete process.env.NEXT_PUBLIC_SITE_URL;
});

test("uses the production origin for local signups unless local redirects are explicitly enabled", () => {
  delete process.env.NEXT_PUBLIC_SITE_URL;
  assert.equal(
    getAuthRedirectUrl("/auth/callback", "http://localhost:3000"),
    "https://promptforger-alpha.vercel.app/auth/callback",
  );
  process.env.NEXT_PUBLIC_SITE_URL = "http://localhost:3000";
  assert.equal(
    getAuthRedirectUrl("/auth/callback", "http://localhost:3000"),
    "http://localhost:3000/auth/callback",
  );
  delete process.env.NEXT_PUBLIC_SITE_URL;
});

test("rejects external redirect paths and insecure non-local origins", () => {
  delete process.env.NEXT_PUBLIC_SITE_URL;
  assert.throws(() => getAuthRedirectUrl("//attacker.example", "https://app.example"));
  process.env.NEXT_PUBLIC_SITE_URL = "http://app.example";
  assert.throws(() => getAuthRedirectUrl("/auth/callback", "https://localhost:3000"));
  delete process.env.NEXT_PUBLIC_SITE_URL;
});
