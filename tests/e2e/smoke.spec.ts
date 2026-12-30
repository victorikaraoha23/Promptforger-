import { expect, test } from "@playwright/test";

test("landing page explains the product and links to the workspace", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(/PromptForge/i);
  await expect(
    page.getByRole("heading", { name: /make a plan/i }).first()
  ).toBeVisible();
  await expect(page.getByRole("link", { name: /plan a project/i })).toHaveAttribute(
    "href",
    "/app"
  );
});

test("login screen exposes accessible sign-in controls", async ({ page }) => {
  await page.goto("/login");
  await expect(
    page.getByRole("heading", { name: /pick up where you left off/i })
  ).toBeVisible();
  await expect(page.getByLabel("Email address")).toHaveAttribute("type", "email");
  await expect(page.getByRole("textbox", { name: "Password" })).toHaveAttribute("type", "password");
  await expect(page.getByRole("button", { name: /sign in/i })).toBeVisible();
});

test("browser security headers use request nonces on login and auth utility pages", async ({ request }) => {
  const supabaseOrigin = new URL(
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? "https://example.supabase.co"
  ).origin;

  for (const path of ["/login", "/reset-password", "/sign-out"]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    const headers = response.headers();
    const csp = headers["content-security-policy"] ?? "";
    const html = await response.text();
    const nonce = csp.match(/'nonce-([^']+)'/)?.[1];

    expect(nonce, `${path} must have a request nonce`).toBeTruthy();
    expect(html, `${path} scripts must carry the response nonce`).toContain(`nonce="${nonce}"`);
    expect(csp).toContain("script-src 'self' 'nonce-");
    expect(csp).toContain("'strict-dynamic'");
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(csp).toContain(`connect-src 'self' ${supabaseOrigin}`);
    expect(csp).toContain(`img-src 'self' data: blob: ${supabaseOrigin}`);
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  }
});

test("workspace redirects unauthenticated visitors to login", async ({ page }) => {
  await page.goto("/app");
  await expect(page).toHaveURL(/\/login(?:\?.*)?$/);
  await expect(
    page.getByRole("heading", { name: /pick up where you left off/i })
  ).toBeVisible();
});

test("auth callback ignores external redirect targets", async ({ page }) => {
  await page.goto("/auth/callback?next=https://example.org");
  await expect(page).toHaveURL(/\/login\?auth_error=missing_confirmation_token$/);
});

test("AI generation endpoint rejects unauthenticated requests", async ({ request }) => {
  const response = await request.post("/api/projects/not-a-project/generate", {
    data: { stage: "discovery" },
  });
  expect(response.status()).toBe(401);
});

test("project mutation endpoint rejects unauthenticated requests", async ({ request }) => {
  const response = await request.patch("/api/projects/not-a-project", {
    data: { name: "Should not save" },
  });
  expect(response.status()).toBe(401);
});

test("source upload endpoint rejects unauthenticated requests", async ({ request }) => {
  const response = await request.post("/api/projects/not-a-project/files");
  expect(response.status()).toBe(401);
});

test("source upload session endpoint rejects unauthenticated requests", async ({ request }) => {
  const response = await request.post("/api/projects/not-a-project/files/upload-session", {
    data: { fileName: "spec.pdf", sizeBytes: 1024 },
  });
  expect(response.status()).toBe(401);
});

test("source deletion endpoint rejects unauthenticated requests", async ({ request }) => {
  const response = await request.delete("/api/projects/not-a-project/files/not-a-file");
  expect(response.status()).toBe(401);
});

test("requirement create endpoint rejects unauthenticated requests", async ({ request }) => {
  const response = await request.post("/api/projects/not-a-project/requirements", { data: { title: "Should not save" } });
  expect(response.status()).toBe(401);
});

test("requirement update and delete endpoints reject unauthenticated requests", async ({ request }) => {
  const update = await request.patch("/api/projects/not-a-project/requirements/not-a-requirement", { data: { status: "Approved" } });
  const remove = await request.delete("/api/projects/not-a-project/requirements/not-a-requirement");
  expect(update.status()).toBe(401);
  expect(remove.status()).toBe(401);
});


test("roadmap reset endpoint rejects unauthenticated requests", async ({ request }) => {
  const response = await request.post("/api/projects/not-a-project/roadmap/reset", {
    data: { reason: "Revise the implementation scope" },
  });
  expect(response.status()).toBe(401);
});
test("login exposes a resend action after an invalid or expired confirmation callback", async ({ page }) => {
  await page.goto("/login?auth_error=confirmation_expired");
  await expect(page.locator(".auth-error")).toContainText(/expired|already used/i);
  await expect(page.getByRole("button", { name: /resend confirmation email/i })).toBeVisible();
});

const authServiceConfigured = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
  process.env.NEXT_PUBLIC_SUPABASE_URL !== "https://example.supabase.co" &&
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY &&
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY !== "sb_publishable_ci_placeholder"
);

test("resending a confirmation email gives clear feedback", async ({ page }) => {
  test.skip(!authServiceConfigured, "A configured Supabase project is required to exercise the resend flow.");
  await page.route("**/auth/v1/resend**", async (route) => {
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "POST, OPTIONS",
        "access-control-allow-headers": "apikey, authorization, content-type, x-client-info",
      } });
      return;
    }
    await route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({}) });
  });
  await page.goto("/login?auth_error=confirmation_expired");
  await page.getByLabel("Email address").fill("builder@example.com");
  await page.getByRole("button", { name: /resend confirmation email/i }).click();
  await expect(page.getByRole("status")).toContainText(/fresh confirmation email is on its way/i);
});

test("confirmation callback rejects malformed and external next paths", async ({ page }) => {
  await page.goto("/auth/callback?next=%2F%2Fattacker.example");
  await expect(page).toHaveURL(/\/login\?auth_error=missing_confirmation_token$/);
  await page.goto("/auth/callback?next=%2F%09%2Fattacker.example");
  await expect(page).toHaveURL(/\/login\?auth_error=missing_confirmation_token$/);
});


test("consultation and blueprint endpoints reject unauthenticated requests", async ({ request }) => {
  const history = await request.get("/api/projects/not-a-project/consultation");
  const turn = await request.post("/api/projects/not-a-project/consultation", { data: { message: "Help me scope this product." } });
  const approval = await request.post("/api/projects/not-a-project/blueprints/approve");
  expect(history.status()).toBe(401);
  expect(turn.status()).toBe(401);
  expect(approval.status()).toBe(401);
});


test("blueprint build-package endpoint rejects unauthenticated requests", async ({ request }) => {
  const response = await request.post("/api/projects/not-a-project/blueprints/not-a-blueprint/build-package");
  expect(response.status()).toBe(401);
});

test("password recovery and SaaS information pages are reachable", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: /forgot password/i }).click();
  await expect(page.getByRole("heading", { name: /reset your password/i })).toBeVisible();
  await expect(page.getByLabel("Email address")).toBeVisible();
  await expect(page.getByLabel("Password")).toHaveCount(0);
  await page.goto("/reset-password");
  await expect(page.getByRole("heading", { name: /choose a new password/i })).toBeVisible();
  await page.goto("/pricing");
  await expect(page.getByRole("heading", { name: /clear direction before you build/i })).toBeVisible();
  await page.goto("/privacy");
  await expect(page.getByRole("heading", { name: "Privacy policy" })).toBeVisible();
  await page.goto("/terms");
  await expect(page.getByRole("heading", { name: "Terms of service" })).toBeVisible();
});
