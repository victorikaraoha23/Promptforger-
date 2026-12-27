import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

let css = "";
test.beforeAll(async () => {
  const globals = (await readFile("src/app/globals.css", "utf8")).replace('@import "tailwindcss";', "");
  const saas = await readFile("src/app/saas.css", "utf8");
  css = `${globals}\n${saas}`;
});

for (const viewport of [{ width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1440, height: 900 }]) {
  test(`long dialogs stay inside a ${viewport.width}px viewport`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.setContent(`<main style="height:1800px;padding:20px"><h1>Workspace</h1><div class="modal-backdrop"><section class="dialog-content modal intake-modal"><header class="dialog-header"><h2 class="dialog-title">New project</h2><p class="dialog-description">Long form test.</p></header><div class="intake-fields">${Array.from({ length: 18 }, (_, index) => `<label>Field ${index + 1}<input value="Long content remains inside the dialog"/><textarea rows="3">More content</textarea></label>`).join("")}</div><div class="modal-actions intake-actions"><button class="secondary-btn">Cancel</button><button class="primary-btn">Continue</button></div></section></div></main>`);
    await page.addStyleTag({ content: css });
    const geometry = await page.locator(".dialog-content").evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, scrollHeight: element.scrollHeight, clientHeight: element.clientHeight, pageWidth: document.documentElement.scrollWidth };
    });
    expect(geometry.left).toBeGreaterThanOrEqual(0);
    expect(geometry.right).toBeLessThanOrEqual(viewport.width);
    expect(geometry.top).toBeGreaterThanOrEqual(0);
    expect(geometry.bottom).toBeLessThanOrEqual(viewport.height);
    expect(geometry.pageWidth).toBeLessThanOrEqual(viewport.width);
    expect(geometry.scrollHeight).toBeGreaterThan(geometry.clientHeight);
  });
}

for (const viewport of [{ width: 320, height: 640 }, { width: 390, height: 844 }]) {
  test(`project switcher stays fully inside a ${viewport.width}px mobile viewport`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.setContent(`<main style="height:1800px;padding:20px"><div class="dialog-overlay"></div><section class="dialog-content modal project-picker-dialog"><header class="dialog-header"><h2 class="dialog-title">Choose a project</h2><p>Switch between workspaces.</p></header><div class="project-picker-search"><input value="Search projects" /></div><div class="project-picker-list">${Array.from({ length: 30 }, (_, index) => `<button>Project ${index + 1}</button>`).join("")}</div><div class="project-picker-footer">Switching projects keeps each project’s work separate.</div></section></main>`);
    await page.addStyleTag({ content: css });
    const geometry = await page.locator(".project-picker-dialog").evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const list = element.querySelector<HTMLElement>(".project-picker-list");
      if (!list) throw new Error("Project list is missing.");
      list.scrollTop = list.scrollHeight;
      const lastProject = list.lastElementChild?.getBoundingClientRect();
      const listRect = list.getBoundingClientRect();
      return {
        left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom,
        pageWidth: document.documentElement.scrollWidth,
        listCanScroll: list.scrollHeight > list.clientHeight,
        lastProjectReachable: Boolean(lastProject && lastProject.bottom <= listRect.bottom + 1),
        dialogScrollHeight: element.scrollHeight,
        dialogClientHeight: element.clientHeight,
      };
    });
    expect(geometry.left).toBeGreaterThanOrEqual(0);
    expect(geometry.right).toBeLessThanOrEqual(viewport.width);
    expect(geometry.top).toBeGreaterThanOrEqual(0);
    expect(geometry.bottom).toBeLessThanOrEqual(viewport.height);
    expect(geometry.pageWidth).toBeLessThanOrEqual(viewport.width);
    expect(geometry.listCanScroll).toBe(true);
    expect(geometry.lastProjectReachable).toBe(true);
    expect(geometry.dialogScrollHeight).toBeGreaterThan(geometry.dialogClientHeight);
  });
}
