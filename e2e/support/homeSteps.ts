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

export async function openWebsite(
  page: Page,
  workspace: string,
): Promise<Page> {
  await page.getByRole("button", { name: `More for ${workspace}` }).click();
  const opened = page.context().waitForEvent("page");
  await page.getByRole("menuitem", { name: "Open on the website" }).click();
  return opened;
}

export async function chooseRemoteAgents(page: Page): Promise<void> {
  await page.getByRole("radio", { name: /^Also from the server/ }).check();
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
  const offered = owner.getByRole("group", {
    name: "Workspaces to copy there",
  });
  for (const choice of await offered.getByRole("checkbox").all()) {
    await choice.uncheck();
  }
  await offered.getByRole("checkbox", { name: workspace, exact: true }).check();
  await owner.getByRole("button", { name: /^Connect / }).click();
  await expect(
    owner.getByRole("heading", { name: "Computer connected" }),
  ).toBeVisible();
}

export async function startMoveFromHome(
  page: Page,
  workspace: string,
  server: string,
): Promise<void> {
  await page.getByRole("button", { name: `More for ${workspace}` }).click();
  await page.getByRole("menuitem", { name: "Move to a server…" }).click();
  await page.getByLabel("Team server link").fill(server);
  await page.getByRole("button", { name: "Move", exact: true }).click();
  await expect(page.getByText(/^Waiting for approval to move/)).toBeVisible();
}
