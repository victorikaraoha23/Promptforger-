import { readFile } from "node:fs/promises";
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

  test("a signed-in owner can ingest sources, plan, export, and rebuild a project", async ({ page }) => {
    const projectName = `PromptForge E2E ${Date.now()}`;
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
      await page.getByRole("radio", { name: /Project files/ }).click();
      await page.getByRole("button", { name: /continue/i }).click();
      await page.getByLabel("Project name").fill(projectName);
      await page.getByLabel("Select project documents").setInputFiles({
        name: "product-brief.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("Product brief: a private workspace for turning product ideas into verifiable engineering plans."),
      });
      await page.getByLabel("What are you building?").fill("A small test project used to verify the authenticated PromptForge workflow.");
      await page.getByRole("button", { name: /continue/i }).click();
      projectCreationAttempted = true;
      await page.getByRole("button", { name: /create workspace/i }).click();
      await expect(page.getByRole("heading", { name: projectName })).toBeVisible();
      await expect(page.getByText("product-brief.txt")).toBeVisible();

      await page.getByRole("button", { name: "Requirements", exact: true }).click();
      await page.getByRole("button", { name: "Generate discovery" }).click();
      await expect(page.getByText(/A focused project workspace that turns an idea/)).toBeVisible();
      await expect(page.getByText("Persist approved planning decisions")).toBeVisible();
      await page.getByRole("button", { name: "Save answers & approve" }).click();
      await expect(page.getByRole("button", { name: "Discovery approved" })).toBeVisible();

      await page.getByRole("button", { name: "Architecture", exact: true }).click();
      await page.getByRole("button", { name: "Generate architecture" }).click();
      await expect(page.getByText("Modular monolith")).toBeVisible();
      await expect(page.getByText("Next.js and TypeScript")).toBeVisible();
      await page.getByRole("button", { name: "Approve architecture" }).click();
      await expect(page.getByRole("button", { name: "Architecture approved" })).toBeVisible();

      await page.getByRole("button", { name: "Planning", exact: true }).click();
      await page.getByRole("button", { name: "Generate roadmap" }).click();
      await expect(page.getByText("ROADMAP / V1")).toBeVisible();
      await expect(page.getByText("4 TASKS SAVED")).toBeVisible();

      await page.getByRole("button", { name: "Tasks & Progress", exact: true }).click();
      const firstTaskTitle = "Persist project context and ownership";
      const status = page.getByLabel(`Status for ${firstTaskTitle}`);
      await expect(status).toHaveValue("ready");
      await status.selectOption("in_progress");
      await expect(status).toHaveValue("in_progress");

      // Reload to prove the task status was committed to Supabase, not just local component state.
      await page.reload();
      await page.getByRole("button", { name: "Tasks & Progress", exact: true }).click();
      await expect(page.getByLabel(`Status for ${firstTaskTitle}`)).toHaveValue("in_progress");

      await page.getByRole("button", { name: "Prompt Studio", exact: true }).click();
      await expect(page.getByText("One focused instruction at a time.")).toBeVisible();
      const downloadPromise = page.waitForEvent("download");
      await page.getByRole("button", { name: "Export build plan" }).click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toContain("implementation-plan.md");
      const downloadPath = await download.path();
      expect(downloadPath).toBeTruthy();
      const exportedPlan = await readFile(downloadPath!, "utf8");
      expect(exportedPlan).toContain(projectName);
      expect(exportedPlan).toContain("Persist project context and ownership");
      expect(exportedPlan).toContain("Project foundation");

      // Reset must preserve the previous plan while unlocking project inputs for a rebuild.
      await page.getByRole("button", { name: "Planning", exact: true }).click();
      await page.getByRole("button", { name: "Reset roadmap" }).click();
      await page.getByRole("button", { name: "Archive & reset" }).click();
      await expect(page.getByRole("status")).toContainText("Roadmap v1 archived");
      await expect(page.getByText("ROADMAP HISTORY")).toBeVisible();
      await expect(page.getByText("ROADMAP / V1")).toBeVisible();

      // The reset increments project context, so discovery and architecture must be regenerated.
      await page.getByRole("button", { name: "Requirements", exact: true }).click();
      await page.getByRole("button", { name: "Generate discovery" }).click();
      await expect(page.getByText("Persist approved planning decisions")).toBeVisible();
      await page.getByRole("button", { name: "Save answers & approve" }).click();
      await expect(page.getByRole("button", { name: "Discovery approved" })).toBeVisible();

      await page.getByRole("button", { name: "Architecture", exact: true }).click();
      await page.getByRole("button", { name: "Generate architecture" }).click();
      await expect(page.getByText("Modular monolith")).toBeVisible();
      await page.getByRole("button", { name: "Approve architecture" }).click();
      await expect(page.getByRole("button", { name: "Architecture approved" })).toBeVisible();

      await page.getByRole("button", { name: "Planning", exact: true }).click();
      await page.getByRole("button", { name: "Generate roadmap" }).click();
      await expect(page.getByText("ROADMAP / V2")).toBeVisible();
      await expect(page.getByText("4 TASKS SAVED")).toBeVisible();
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
