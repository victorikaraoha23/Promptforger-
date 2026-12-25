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

test("workspace redirects unauthenticated visitors to login", async ({ page }) => {
  await page.goto("/app");
  await expect(page).toHaveURL(/\/login(?:\?.*)?$/);
  await expect(
    page.getByRole("heading", { name: /pick up where you left off/i })
  ).toBeVisible();
});

test("auth callback ignores external redirect targets", async ({ page }) => {
  await page.goto("/auth/callback?next=https://example.org");
  await expect(page).toHaveURL(/\/login\?error=auth$/);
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
