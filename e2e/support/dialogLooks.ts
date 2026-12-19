import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { openPluginsDialog, openSwitcher } from "./teamSteps";

const repoRoot = join(import.meta.dirname, "..", "..");
export const controlsPlugin = join(
  repoRoot,
  "e2e",
  "fixtures",
  "plugins",
  "controls",
);
export const linksPlugin = join(repoRoot, "examples", "plugins", "links");
export const imagesPlugin = join(repoRoot, "examples", "plugins", "images");

export async function installFolder(page: Page, folder: string): Promise<void> {
  const dialog = await openPluginsDialog(page);
  await dialog.locator('input[type="file"]').setInputFiles(folder);
  await dialog
    .getByText(/can read and change everything you can in CoNotes/)
    .waitFor();
  const loaded = page.waitForResponse((response) =>
    /\/api\/plugins\/[^/]+\/[^/]+\/.+\.js$/.test(response.url()),
  );
  await dialog.getByRole("button", { name: /^(Install|Update)$/ }).click();
  await loaded;
  await page.waitForFunction(
    () => sessionStorage.getItem("conotes.plugins.starting") === null,
  );
  await dialog.getByRole("button", { name: "Done" }).click();
  await dialog.waitFor({ state: "hidden" });
}

export async function openPagePicker(page: Page): Promise<Locator> {
  await page
    .locator('link[href*="/api/plugins/links/"]')
    .waitFor({ state: "attached" });
  await page.locator(".page-view:not([hidden]) .conotes-prose").click();
  await page.keyboard.press("ControlOrMeta+Shift+L");
  const picker = page.getByRole("dialog", { name: "Link to page" });
  await picker.waitFor();
  return picker;
}

export async function showPanel(page: Page, name: string): Promise<void> {
  if ((page.viewportSize()?.width ?? 1440) < 760) {
    await page.keyboard.press("Escape");
  }
  const toggle = page.getByRole("button", { name: "Chat", exact: true });
  if ((await toggle.getAttribute("aria-expanded")) !== "true") {
    await toggle.click();
  }
  await page
    .getByRole("group", { name: "Show" })
    .getByRole("button", { name, exact: true })
    .click();
}

export const dialogLooks: Record<string, (page: Page) => Promise<void>> = {
  theme: async (page) => {
    await openSwitcher(page);
    await page.getByRole("menuitem", { name: "Theme…" }).click();
    await page.getByRole("dialog", { name: "Theme" }).waitFor();
    await page.getByLabel(/Import a custom theme/).setInputFiles({
      name: "paper.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({ name: "Paper", base: "light", tokens: {} }),
      ),
    });
    await page.getByRole("button", { name: "Remove custom theme" }).waitFor();
  },
  plugins: async (page) => {
    await installFolder(page, linksPlugin);
    await installFolder(page, imagesPlugin);
    await openPluginsDialog(page);
  },
  "plugin-settings": async (page) => {
    await installFolder(page, controlsPlugin);
    const dialog = await openPluginsDialog(page);
    await dialog.getByText("Settings", { exact: true }).click();
    await dialog.getByRole("button", { name: "Save" }).waitFor();
  },
  "plugin-panel": async (page) => {
    await installFolder(page, controlsPlugin);
    await showPanel(page, "Controls");
  },
  "plugin-links": async (page) => {
    await installFolder(page, linksPlugin);
    await showPanel(page, "Links");
  },
  "plugin-images": async (page) => {
    await installFolder(page, imagesPlugin);
    await showPanel(page, "Images");
  },
  "plugin-picker": async (page) => {
    await installFolder(page, linksPlugin);
    if ((page.viewportSize()?.width ?? 1440) < 760) {
      await page.keyboard.press("Escape");
    }
    await openPagePicker(page);
  },
};
