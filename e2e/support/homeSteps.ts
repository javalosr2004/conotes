import { test as base, expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { startHome } from "./startHome";
import type { HomeApp } from "./startHome";

export { expect };

export const homeTest = base.extend<{ homeApp: HomeApp }>({
  // eslint-disable-next-line no-empty-pattern
  homeApp: async ({}, use) => {
    const app = await startHome();
    await use(app);
    await app.close();
  },
  page: async ({ page }, use) => {
    const errors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    page.on("pageerror", (error) => {
      errors.push(error.message);
    });
    await use(page);
    expect(errors, "console errors").toEqual([]);
  },
});

export function folderBrowser(page: Page, name: string): Locator {
  return page.getByRole("dialog", { name });
}

export async function createFirstWorkspace(
  page: Page,
  name: string,
): Promise<void> {
  await page.getByLabel("Name").fill(name);
  await page
    .getByRole("button", { name: "Create your first workspace" })
    .click();
  await expect(page).toHaveURL(/\/w\/[0-9a-f-]+\/Welcome$/);
}

export async function showAllWorkspaces(page: Page): Promise<void> {
  const toggle = page.getByRole("button", { name: "Sidebar", exact: true });
  if ((await toggle.getAttribute("aria-expanded")) === "false") {
    await toggle.click();
  }
  await page.getByRole("button", { name: /^Workspace: / }).click();
  await page.getByRole("menuitem", { name: "All workspaces…" }).click();
  await expect(page.getByRole("heading", { name: "Workspaces" })).toBeVisible();
}

export async function approveFromHome(
  owner: Page,
  link: string,
  workspace: string,
): Promise<void> {
  await owner.goto(link);
  await expect(
    owner.getByRole("heading", { name: /^Connect .+\?$/ }),
  ).toBeVisible();
  await owner
    .getByLabel("Workspace to copy there")
    .selectOption({ label: workspace });
  await owner.getByRole("button", { name: /^Connect / }).click();
  await expect(
    owner.getByRole("heading", { name: "Computer connected" }),
  ).toBeVisible();
}
