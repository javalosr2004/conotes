import { cp, mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { serveHome } from "conotes";
import { sourceToolBridge } from "@conotes/runtime";
import { pageTitle, treeItem } from "../support/app";
import { conotesInside } from "../support/cliInside";
import { expect, folderBrowser, homeTest } from "../support/homeSteps";
import { fixtureFolder } from "../support/startApp";
import { openSwitcher, switcher } from "../support/teamSteps";
import { expectAccessible } from "../support/test";

interface Inside {
  home: string;
  link: string;
}

const test = homeTest.extend<{ inside: Inside }>({
  // eslint-disable-next-line no-empty-pattern
  inside: async ({}, use) => {
    const temporary = await realpath(
      await mkdtemp(join(tmpdir(), "conotes-inside-")),
    );
    const home = join(temporary, "ana");
    const garden = join(home, "Notes", "Garden");
    const kitchen = join(home, "Notes", "Kitchen");
    await cp(fixtureFolder("notebook"), garden, { recursive: true });
    await mkdir(kitchen, { recursive: true });
    for (const folder of [kitchen, garden]) {
      const app = await serveHome({
        port: 0,
        home,
        folder,
        toolBridge: sourceToolBridge(),
      });
      await app.close();
    }
    const cli = await conotesInside(home, garden);
    await use({ home, link: cli.link });
    await cli.close();
    await rm(temporary, { recursive: true, force: true });
  },
});

async function choose(page: Page, name: string): Promise<void> {
  await openSwitcher(page);
  await page.getByRole("menuitem", { name }).click();
}

test("conotes started inside a workspace opens it, and the header still switches workspaces and goes home", async ({
  page,
  inside,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });

  await test.step("the workspace it was started in opens", async () => {
    await page.goto(inside.link);
    await expect(switcher(page)).toHaveAccessibleName(
      "Workspace: Garden. Switch workspace",
    );
    await expect(treeItem(page, "Reading list")).toBeVisible();
  });

  await test.step("the header lists the other workspaces and ways to start another", async () => {
    await openSwitcher(page);
    const menu = page.getByRole("menu", { name: "Workspaces" });
    await expect(
      menu.getByRole("menuitemcheckbox", { name: "Garden" }),
    ).toHaveAttribute("aria-checked", "true");
    await expect(
      menu.getByRole("menuitemcheckbox", { name: "Kitchen" }),
    ).toHaveAttribute("aria-checked", "false");
    await expect(menu.getByRole("menuitem")).toHaveText([
      "All workspaces…",
      "New workspace…",
      "Open folder…",
      "Add a template",
      "Add agent instructions",
      "Plugins…",
      "Theme…",
    ]);
    await expectAccessible(page);
  });

  await test.step("choosing another workspace opens it", async () => {
    await page.getByRole("menuitemcheckbox", { name: "Kitchen" }).click();
    await expect(switcher(page)).toHaveAccessibleName(
      "Workspace: Kitchen. Switch workspace",
    );
    await expect(page).toHaveURL(/\/w\/[0-9a-f-]+/);
  });

  await test.step("All workspaces… shows the home with both", async () => {
    await choose(page, "All workspaces…");
    await expect(
      page.getByRole("heading", { name: "Workspaces" }),
    ).toBeVisible();
    const list = page.getByRole("list", {
      name: "Workspaces on this computer",
    });
    await expect(list.getByRole("button", { name: /^Garden/ })).toBeVisible();
    await expect(list.getByRole("button", { name: /^Kitchen/ })).toBeVisible();
    await list.getByRole("button", { name: /^Garden/ }).click();
    await expect(pageTitle(page)).toBeVisible();
  });

  await test.step("New workspace… opens the home's new workspace form", async () => {
    await choose(page, "New workspace…");
    const form = page.getByRole("form", { name: "New workspace" });
    await expect(form.getByLabel("Name")).toBeFocused();
    await form.getByLabel("Name").fill("Pantry");
    await form.getByRole("button", { name: "Create workspace" }).click();
    await expect(switcher(page)).toHaveAccessibleName(
      "Workspace: Pantry. Switch workspace",
    );
  });

  await test.step("Open folder… opens the home's folder browser", async () => {
    await choose(page, "Open folder…");
    const browser = folderBrowser(page, "Open a folder of notes");
    await expect(browser.getByRole("list", { name: "Folders" })).toBeVisible();
    await browser.getByRole("button", { name: "Home" }).click();
    await browser.getByRole("button", { name: "Notes", exact: true }).click();
    await browser.getByRole("button", { name: "Kitchen" }).click();
    await browser.getByRole("button", { name: "Open this folder" }).click();
    await expect(switcher(page)).toHaveAccessibleName(
      "Workspace: Kitchen. Switch workspace",
    );
  });
});
