import { randomBytes } from "node:crypto";
import { appendFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const apiUrl = process.env.API_URL;
const serviceRoleKey = process.env.SERVICE_ROLE_KEY;
const githubEnv = process.env.GITHUB_ENV;
const publishableKey = process.env.PUBLISHABLE_KEY || process.env.ANON_KEY;

if (!apiUrl || !serviceRoleKey || !githubEnv || !publishableKey) {
  throw new Error("Local Supabase credentials or GitHub Actions environment are missing.");
}

const runId = process.env.GITHUB_RUN_ID || "local";
const runAttempt = process.env.GITHUB_RUN_ATTEMPT || "1";
const suffix = `${runId}-${runAttempt}`;
const admin = createClient(apiUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const users = [
  { email: `promptforge-e2e-owner-${suffix}@example.test`, emailEnv: "E2E_TEST_EMAIL", passwordEnv: "E2E_TEST_PASSWORD" },
  { email: `promptforge-e2e-second-${suffix}@example.test`, emailEnv: "E2E_TEST_SECOND_EMAIL", passwordEnv: "E2E_TEST_SECOND_PASSWORD" },
];

const env = {
  NEXT_PUBLIC_SUPABASE_URL: apiUrl,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: publishableKey,
};

for (const user of users) {
  const password = randomBytes(32).toString("base64url");
  const { error } = await admin.auth.admin.createUser({
    email: user.email,
    password,
    email_confirm: true,
  });

  if (error) {
    throw new Error(`Could not provision disposable E2E user ${user.email}: ${error.message}`);
  }

  env[user.emailEnv] = user.email;
  env[user.passwordEnv] = password;
}

appendFileSync(
  githubEnv,
  Object.entries(env).map(([key, value]) => `${key}=${value}`).join("\n") + "\n",
  { mode: 0o600 },
);

console.log("Created two confirmed, per-run E2E users in the ephemeral local Supabase project.");
