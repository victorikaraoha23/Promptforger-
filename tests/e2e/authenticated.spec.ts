import { expect, test } from "@playwright/test";

const email = process.env.E2E_TEST_EMAIL;
const password = process.env.E2E_TEST_PASSWORD;
const secondEmail = process.env.E2E_TEST_SECOND_EMAIL;
const secondPassword = process.env.E2E_TEST_SECOND_PASSWORD;
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const authenticatedE2EConfigured = Boolean(
  email && password && supabaseUrl && supabaseKey && supabaseUrl !== "https://example.supabase.co",
);
const productionSupabaseHost = "fxuyaarkwmhbyhtjrfor.supabase.co";
if (
  authenticatedE2EConfigured
  && new URL(supabaseUrl!).hostname === productionSupabaseHost
) {
  throw new Error("Authenticated E2E tests are destructive and must never target the production Supabase project.");
}

async function signIn(page: import("@playwright/test").Page, userEmail = email!, userPassword = password!) {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(userEmail);
  await page.getByLabel("Password", { exact: true }).fill(userPassword);
  await page.getByRole("button", { name: /^sign in/i }).click();
  await expect(page).toHaveURL(/\/app(?:\?.*)?$/);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
}

async function getSessionHeaders(page: import("@playwright/test").Page) {
  const cookies = await page.context().cookies();
  const authCookies = cookies
    .filter(({ name }) => /^sb-.+-auth-token(?:\.\d+)?$/.test(name))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const session = (() => {
    if (!authCookies.length) return null;
    try {
      const encoded = authCookies.map(({ value }) => decodeURIComponent(value)).join("");
      const payload = encoded.startsWith("base64-")
        ? Buffer.from(encoded.slice("base64-".length), "base64").toString("utf8")
        : encoded;
      return JSON.parse(payload) as { access_token?: string } | null;
    } catch {
      return null;
    }
  })();
  expect(session?.access_token, "Supabase browser session should be available").toBeTruthy();
  return { apikey: supabaseKey!, Authorization: `Bearer ${session!.access_token}` };
}

async function readProjectRecords(page: import("@playwright/test").Page, projectName: string) {
  const headers = await getSessionHeaders(page);
  const projectsResponse = await page.request.get(
    `${supabaseUrl}/rest/v1/projects?select=id,owner_id&name=eq.${encodeURIComponent(projectName)}`, { headers },
  );
  expect(projectsResponse.ok()).toBeTruthy();
  const projects = await projectsResponse.json() as Array<{ id: string; owner_id: string }>;
  expect(projects).toHaveLength(1);
  const projectId = projects[0].id;
  const ownerId = projects[0].owner_id;

  const [turnsResponse, blueprintsResponse, analysesResponse, tasksResponse] = await Promise.all([
    page.request.get(`${supabaseUrl}/rest/v1/project_consultation_turns?select=id,status,context_version,user_message&project_id=eq.${projectId}&order=turn_number.asc`, { headers }),
    page.request.get(`${supabaseUrl}/rest/v1/project_blueprints?select=id,version,context_version,consultation_turn_id,approved_at&project_id=eq.${projectId}`, { headers }),
    page.request.get(`${supabaseUrl}/rest/v1/project_analyses?select=kind,source_blueprint_id,approved_at&project_id=eq.${projectId}`, { headers }),
    page.request.get(`${supabaseUrl}/rest/v1/project_tasks?select=id,title,status&project_id=eq.${projectId}`, { headers }),
  ]);
  for (const response of [turnsResponse, blueprintsResponse, analysesResponse, tasksResponse]) {
    expect(response.ok(), "Owner should be able to inspect their project lifecycle records").toBeTruthy();
  }
  return {
    projectId,
    ownerId,
    headers,
    turns: await turnsResponse.json() as Array<{ id: string; status: string; context_version: number; user_message: string }>,
    blueprints: await blueprintsResponse.json() as Array<{ id: string; version: number; context_version: number; consultation_turn_id: string; approved_at: string | null }>,
    analyses: await analysesResponse.json() as Array<{ kind: string; source_blueprint_id: string | null; approved_at: string | null }>,
    tasks: await tasksResponse.json() as Array<{ id: string; title: string; status: string }>,
  };
}

test.describe("authenticated project lifecycle", () => {
  test.describe.configure({ timeout: 120_000 });
  test.skip(
    !authenticatedE2EConfigured,
    "Configure a dedicated non-production Supabase project and confirmed E2E_TEST_EMAIL/E2E_TEST_PASSWORD account.",
  );

  test("desktop sidebar stays within the viewport and scrolls independently", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 480 });
    await signIn(page);
    const sidebar = page.locator(".sidebar");
    await expect(sidebar).toBeVisible();
    const dimensions = await sidebar.evaluate((element) => ({
      height: element.getBoundingClientRect().height,
      clientHeight: element.clientHeight,
      scrollHeight: element.scrollHeight,
    }));
    expect(dimensions.height).toBeLessThanOrEqual(480);
    expect(dimensions.scrollHeight).toBeGreaterThan(dimensions.clientHeight);
    const scrollTop = await sidebar.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
      return element.scrollTop;
    });
    expect(scrollTop).toBeGreaterThan(0);
  });

  test("owner can consult, approve a blueprint, generate a build package, and resume it", async ({ page }) => {
    const projectName = `PromptForge lifecycle ${Date.now()}`;
    let projectCreationAttempted = false;
    page.on("dialog", (dialog) => dialog.type() === "prompt" ? dialog.accept(projectName) : dialog.accept());

    try {
      await signIn(page);
      await page.getByRole("button", { name: "New project" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.getByRole("radio", { name: /A new idea/ }).click();
      await page.getByRole("button", { name: /continue/i }).click();
      await page.getByLabel("Project name").fill(projectName);
      await page.getByLabel("Project description").fill(
        "A private workspace that helps independent builders turn product ideas into clear, reviewable engineering plans and implementation tasks.",
      );
      await page.getByRole("button", { name: /continue/i }).click();
      await expect(page.getByText(projectName)).toBeVisible();
      projectCreationAttempted = true;
      await page.getByRole("button", { name: /create workspace/i }).click();
      await expect(page.getByRole("heading", { name: projectName, level: 1 })).toBeVisible();

      await page.getByRole("button", { name: "Define product", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Bring the idea. We’ll work out the build." })).toBeVisible();
      await page.getByLabel("Continue the conversation").fill(
        "Prioritize a simple private project workspace, clear requirements, and actionable tasks. Keep the first release small.",
      );
      await page.getByRole("button", { name: /^send$/i }).click();
      await expect(page.getByText("A simple modular web application")).toBeVisible({ timeout: 30_000 });
      await expect(page.getByText("Ready for your review")).toBeVisible();
      await expect(page.getByLabel("Your answer")).toBeVisible();
      await page.getByLabel("Your answer").fill("Only the signed-in project owner should own and access their projects.");
      await page.getByRole("button", { name: "Apply answers to consultation" }).click();
      await expect(page.getByLabel("Your answer")).toHaveCount(0);
      await expect(page.getByText("Your answers were applied to the consultation. Review the updated proposal and remaining questions.")).toBeVisible();
      await page.getByRole("button", { name: "Approve & continue" }).click();
      await expect(page.getByText("Approval confirmed")).toBeVisible();
      await expect(page.getByRole("button", { name: "Continue to implementation planning" })).toBeVisible();
      await page.getByRole("button", { name: "Continue to implementation planning" }).click();
      await expect(page.getByRole("button", { name: "Generate implementation plan", exact: true })).toBeVisible();

      const approved = await readProjectRecords(page, projectName);
      const lockWrite = await page.request.post(`${supabaseUrl}/rest/v1/project_generation_locks`, {
        headers: { ...approved.headers, Prefer: "return=minimal" },
        data: { project_id: approved.projectId, owner_id: approved.ownerId, operation: "workflow", expires_at: new Date(Date.now() + 60_000).toISOString() },
      });
      const usageWrite = await page.request.post(`${supabaseUrl}/rest/v1/generation_usage_reservations`, {
        headers: { ...approved.headers, Prefer: "return=minimal" },
        data: { owner_id: approved.ownerId },
      });
      expect([401, 403]).toContain(lockWrite.status());
      expect([401, 403]).toContain(usageWrite.status());

      // The public entry point remains callable, but the privileged implementation
      // is no longer a SECURITY DEFINER function in the exposed public schema.
      const lockRpc = await page.request.post(`${supabaseUrl}/rest/v1/rpc/acquire_project_generation_lock`, {
        headers: approved.headers,
        data: { p_project_id: approved.projectId, p_operation: "workflow" },
      });
      expect(lockRpc.ok(), `Owner lock RPC should succeed: ${lockRpc.status()} ${await lockRpc.text()}`).toBeTruthy();
      expect(await lockRpc.json(), "Owner should acquire the project lock").toBe(true);
      const releaseRpc = await page.request.post(`${supabaseUrl}/rest/v1/rpc/release_project_generation_lock`, {
        headers: approved.headers,
        data: { p_project_id: approved.projectId },
      });
      expect(releaseRpc.ok(), `Owner release RPC should succeed: ${releaseRpc.status()} ${await releaseRpc.text()}`).toBeTruthy();

      expect(approved.turns).toHaveLength(2);
      expect(approved.turns[1].status).toBe("ready_for_review");
      expect(approved.turns[1].user_message).toContain("Only the signed-in project owner");
      expect(approved.blueprints).toHaveLength(1);
      expect(approved.blueprints[0].consultation_turn_id).toBe(approved.turns[1].id);
      expect(approved.blueprints[0].approved_at).toBeTruthy();
      expect(approved.blueprints[0].context_version).toBe(approved.turns[1].context_version);

      await page.getByRole("button", { name: "Build plan", exact: true }).click();
      await page.getByRole("button", { name: "Generate implementation plan" }).click();
      await expect(page.getByText("ROADMAP / V1")).toBeVisible({ timeout: 45_000 });
      await expect(page.getByText("4 TASKS SAVED")).toBeVisible();

      const planned = await readProjectRecords(page, projectName);
      expect(planned.tasks.length).toBeGreaterThan(0);
      expect(planned.analyses.some((analysis) => analysis.kind === "roadmap"
        && analysis.source_blueprint_id === approved.blueprints[0].id)).toBeTruthy();

      await page.getByRole("button", { name: "Build & track", exact: true }).click();
      const taskTitle = "Persist project context and ownership";
      const status = page.getByLabel(`Status for ${taskTitle}`);
      await expect(status).toBeVisible();
      await status.selectOption("in_progress");
      await expect(status).toHaveValue("in_progress");
      await page.reload();
      await page.getByRole("button", { name: "Build & track", exact: true }).click();
      const resumedStatus = page.getByLabel(`Status for ${taskTitle}`);
      await expect(resumedStatus).toBeVisible({ timeout: 15_000 });
      await expect(resumedStatus).toHaveValue("in_progress");

      const resumed = await readProjectRecords(page, projectName);
      expect(resumed.tasks.find((task) => task.title === taskTitle)?.status).toBe("in_progress");
      expect(resumed.analyses.some((analysis) => analysis.kind === "roadmap"
        && analysis.source_blueprint_id === approved.blueprints[0].id)).toBeTruthy();
    } finally {
      if (projectCreationAttempted) {
        await page.goto("/app").catch(() => undefined);
        await page.getByRole("button", { name: /^Projects(?:\s+\d+)?$/ }).click({ timeout: 5_000 }).catch(() => undefined);
        const trashButton = page.getByRole("button", { name: `Move ${projectName} to Trash` });
        if (await trashButton.count().catch(() => 0)) {
          await trashButton.click().catch(() => undefined);
          await page.getByRole("status").filter({ hasText: `${projectName}” moved to Trash` })
            .waitFor({ state: "visible", timeout: 10_000 }).catch(() => undefined);
          await page.getByRole("button", { name: /^Trash(?:\s+\d+)?$/ })
            .click({ timeout: 5_000 }).catch(() => undefined);
          const deleteButton = page.getByRole("button", { name: `Permanently delete ${projectName}` });
          await deleteButton.waitFor({ state: "visible", timeout: 5_000 }).catch(() => undefined);
          await deleteButton.click({ timeout: 5_000 }).catch(() => undefined);
          await expect(page.getByRole("status")).toContainText(`${projectName}” and its PromptForge data were deleted`).catch(() => undefined);
        }
      }
    }
  });

  test("a second authenticated owner cannot read another owner's project", async ({ browser }) => {
    test.skip(
      !secondEmail || !secondPassword,
      "Configure a second dedicated non-production E2E account to verify cross-owner isolation.",
    );
    const ownerContext = await browser.newContext();
    const secondContext = await browser.newContext();
    const ownerPage = await ownerContext.newPage();
    const secondPage = await secondContext.newPage();
    const projectName = `PromptForge isolation ${Date.now()}`;
    let projectCreationAttempted = false;
    let storagePath: string | null = null;
    let ownerRecordsProjectId: string | null = null;
    ownerPage.on("dialog", (dialog) => dialog.type() === "prompt" ? dialog.accept(projectName) : dialog.accept());

    try {
      await signIn(ownerPage);
      await ownerPage.getByRole("button", { name: "New project" }).click();
      await expect(ownerPage.getByRole("dialog")).toBeVisible();
      await ownerPage.getByRole("radio", { name: /A new idea/ }).click();
      await ownerPage.getByRole("button", { name: /continue/i }).click();
      await ownerPage.getByLabel("Project name").fill(projectName);
      await ownerPage.getByLabel("Project description").fill(
        "A private project used to verify that one account cannot read another account's project data.",
      );
      await ownerPage.getByRole("button", { name: /continue/i }).click();
      await expect(ownerPage.getByText(projectName)).toBeVisible();
      projectCreationAttempted = true;
      await ownerPage.getByRole("button", { name: /create workspace/i }).click();
      await expect(ownerPage.getByRole("heading", { name: projectName, level: 1 })).toBeVisible();

      await ownerPage.getByRole("button", { name: "Define product", exact: true }).click();
      await expect(ownerPage.getByRole("heading", { name: "Bring the idea. We’ll work out the build." })).toBeVisible();
      await ownerPage.getByLabel("Continue the conversation").fill(
        "Create a small private project workspace with clear ownership boundaries and a focused first release.",
      );
      await ownerPage.getByRole("button", { name: /^send$/i }).click();
      await expect(ownerPage.getByText("A simple modular web application")).toBeVisible({ timeout: 30_000 });
      await expect(ownerPage.getByText("Ready for your review")).toBeVisible();
      await ownerPage.getByRole("button", { name: "Approve & continue" }).click();
      await expect(ownerPage.getByText("Approval confirmed")).toBeVisible();
      await ownerPage.getByRole("button", { name: "Continue to implementation planning" }).click();
      await expect(ownerPage.getByRole("button", { name: "Generate implementation plan", exact: true })).toBeVisible();

      const ownerRecords = await readProjectRecords(ownerPage, projectName);
      ownerRecordsProjectId = ownerRecords.projectId;
      expect(ownerRecords.blueprints).toHaveLength(1);

      // Use the real upload-session flow so Storage sees the required live
      // project-scoped upload lock before accepting the object.
      const uploadSession = await ownerPage.request.post(
        `/api/projects/${ownerRecords.projectId}/files/upload-session`,
        { data: { fileName: "e2e-storage-isolation.txt", sizeBytes: "private storage isolation regression fixture".length } },
      );
      expect(uploadSession.status(), "Owner should be able to create a private asset upload session").toBe(201);
      const uploadSessionData = await uploadSession.json() as { storagePath: string };
      storagePath = uploadSessionData.storagePath;
      const storageObjectUrl = `${supabaseUrl}/storage/v1/object/project-assets/${storagePath.split("/").map(encodeURIComponent).join("/")}`;
      const uploadResponse = await ownerPage.request.post(storageObjectUrl, {
        headers: { ...ownerRecords.headers, "content-type": "text/plain", "x-upsert": "false" },
        data: "private storage isolation regression fixture",
      });
      expect(uploadResponse.ok(), `Owner upload should succeed: ${uploadResponse.status()} ${await uploadResponse.text()}`).toBeTruthy();
      const ownerDownload = await ownerPage.request.get(storageObjectUrl, { headers: ownerRecords.headers });
      expect(ownerDownload.status(), "Owner should be able to download their private project asset").toBe(200);
      expect(ownerRecords.blueprints[0].approved_at).toBeTruthy();

      await signIn(secondPage, secondEmail!, secondPassword!);
      const secondHeaders = await getSessionHeaders(secondPage);
      const crossOwnerLockRpc = await secondPage.request.post(
        `${supabaseUrl}/rest/v1/rpc/acquire_project_generation_lock`,
        { headers: secondHeaders, data: { p_project_id: ownerRecords.projectId, p_operation: "workflow" } },
      );
      expect([400, 403, 404]).toContain(crossOwnerLockRpc.status());
      const secondStorageObjectUrl = `${supabaseUrl}/storage/v1/object/project-assets/${storagePath!.split("/").map(encodeURIComponent).join("/")}`;
      const [projectsResponse, blueprintsResponse, handoffResponse, storageDownload] = await Promise.all([
        secondPage.request.get(`${supabaseUrl}/rest/v1/projects?select=id&id=eq.${ownerRecords.projectId}`, { headers: secondHeaders }),
        secondPage.request.get(`${supabaseUrl}/rest/v1/project_blueprints?select=id&project_id=eq.${ownerRecords.projectId}`, { headers: secondHeaders }),
        secondPage.request.get(`/api/projects/${ownerRecords.projectId}/handoff`),
        secondPage.request.get(secondStorageObjectUrl, { headers: secondHeaders }),
      ]);
      expect(projectsResponse.ok()).toBeTruthy();
      expect(blueprintsResponse.ok()).toBeTruthy();
      expect(await projectsResponse.json()).toEqual([]);
      expect(await blueprintsResponse.json()).toEqual([]);
      expect(handoffResponse.status()).toBe(404);
      expect([400, 403, 404]).toContain(storageDownload.status());
    } finally {
      if (storagePath && ownerRecordsProjectId) {
        // The application endpoint removes the object and releases the upload
        // lock in one owner-authorized cleanup operation.
        await ownerPage.request.delete(`/api/projects/${ownerRecordsProjectId}/files/upload-session`, {
          data: { storagePath },
        }).catch(() => undefined);
      }
      if (projectCreationAttempted) {
        await ownerPage.goto("/app").catch(() => undefined);
        await ownerPage.getByRole("button", { name: /^Projects(?:\s+\d+)?$/ }).click({ timeout: 5_000 }).catch(() => undefined);
        const trashButton = ownerPage.getByRole("button", { name: `Move ${projectName} to Trash` });
        if (await trashButton.count().catch(() => 0)) {
          await trashButton.click().catch(() => undefined);
          await ownerPage.getByRole("status").filter({ hasText: `${projectName}” moved to Trash` })
            .waitFor({ state: "visible", timeout: 10_000 }).catch(() => undefined);
          await ownerPage.getByRole("button", { name: /^Trash(?:\s+\d+)?$/ })
            .click({ timeout: 5_000 }).catch(() => undefined);
          const deleteButton = ownerPage.getByRole("button", { name: `Permanently delete ${projectName}` });
          await deleteButton.waitFor({ state: "visible", timeout: 5_000 }).catch(() => undefined);
          await deleteButton.click({ timeout: 5_000 }).catch(() => undefined);
        }
      }
      await ownerContext.close();
      await secondContext.close();
    }
  });

});
