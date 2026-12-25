import { expect, test } from "@playwright/test";

const email = process.env.E2E_TEST_EMAIL;
const password = process.env.E2E_TEST_PASSWORD;
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const authenticatedE2EConfigured = Boolean(
  email && password && supabaseUrl && supabaseKey && supabaseUrl !== "https://example.supabase.co"
);

test.describe("authenticated project workflow", () => {
  test.skip(
    !authenticatedE2EConfigured,
    "Configure the Supabase project URL/key and E2E_TEST_EMAIL/E2E_TEST_PASSWORD for a dedicated test account.",
  );

  test("a signed-in owner can create a project and save a requirement", async ({ page }) => {
    const projectName = `PromptForge E2E ${Date.now()}`;
    const requirementTitle = `E2E requirement ${Date.now()}`;
    let projectCreationAttempted = false;
    page.on("dialog", (dialog) => dialog.accept());

    try {
      await page.goto("/login");
      await page.getByLabel("Email address").fill(email!);
      await page.getByLabel("Password").fill(password!);
      await page.getByRole("button", { name: /^sign in/i }).click();
      await expect(page).toHaveURL(/\/app(?:\?.*)?$/);
      await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();

      await page.getByRole("button", { name: "New project" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.getByRole("button", { name: /continue/i }).click();
      await page.getByLabel("Project name").fill(projectName);
      await page.getByLabel("What are you building?").fill("A small test project used to verify the authenticated PromptForge workflow.");
      await page.getByRole("button", { name: /continue/i }).click();
      projectCreationAttempted = true;
      await page.getByRole("button", { name: /create workspace/i }).click();
      await expect(page.getByRole("heading", { name: projectName })).toBeVisible();

      await page.getByRole("button", { name: "Requirements" }).click();
      await page.getByRole("button", { name: "Add requirement" }).click();
      await page.getByLabel("Title").fill(requirementTitle);
      await page.getByLabel("Description").fill("The authenticated owner can persist a project requirement.");
      await page.getByLabel("Acceptance criteria").fill("The saved requirement appears in the project's requirements register.");
      await page.getByRole("button", { name: "Save requirement" }).click();
      await expect(page.getByRole("heading", { name: requirementTitle })).toBeVisible();
    } finally {
      // Clean up only the uniquely named project created by this dedicated test account.
      if (projectCreationAttempted) {
        await page.goto("/app").catch(() => undefined);
        await page.getByRole("button", { name: "Projects", exact: true }).click().catch(() => undefined);
        const projectRow = page.getByRole("button", { name: new RegExp(projectName) });
        if (await projectRow.count().catch(() => 0)) {
          await projectRow.click().catch(() => undefined);
          await page.getByRole("button", { name: "Delete", exact: true }).click().catch(() => undefined);
          await expect(page.getByRole("status")).toContainText("Project and its uploaded files deleted.").catch(() => undefined);
        }
      }
    }
  });
});
