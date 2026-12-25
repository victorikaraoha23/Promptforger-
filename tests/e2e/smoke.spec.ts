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
