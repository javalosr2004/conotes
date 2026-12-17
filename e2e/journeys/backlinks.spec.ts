import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import {
  linkFromReadingList,
  openApp,
  pageTitle,
  tree,
  treeItem,
} from "../support/app";
import { expect, expectAccessible, test } from "../support/test";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
});

function linkedFrom(page: Page) {
  return page
    .locator(".page-view:not([hidden])")
    .getByRole("region", { name: "Linked from" });
}

test("a page lists the pages that link to it, and follows them", async ({
  page,
  app,
  step,
}) => {
  await step("a page nothing links to shows no Linked from", async () => {
    await openApp(page, "/Garden");
    await expect(pageTitle(page)).toHaveText("Garden");
    await expect(linkedFrom(page)).toHaveCount(0);
  });

  await step("linking Reading list to Garden lists it on Garden", async () => {
    await treeItem(page, "Reading list").click();
    await linkFromReadingList(page);
    await treeItem(page, "Garden").click();
    const item = linkedFrom(page).getByRole("button");
    await expect(item).toHaveText(/Reading list/);
    await expect(item).toContainText("Seeds for the garden beds.");
    await expectAccessible(page);
  });

  await step("renaming the linking page renames it there", async () => {
    await treeItem(page, "Reading list").focus();
    await page.keyboard.press("F2");
    const field = tree(page).getByRole("textbox", { name: "Page name" });
    await field.fill("Winter reading");
    await page.keyboard.press("Enter");
    await treeItem(page, "Garden").click();
    await expect(linkedFrom(page).getByRole("button")).toHaveText(
      /Winter reading/,
    );
  });

  await step("clicking a linking page opens it", async () => {
    await linkedFrom(page).getByRole("button").click();
    await expect(pageTitle(page)).toHaveText("Winter reading");
  });

  await step("a link written by hand on disk shows up", async () => {
    const welcome = join(app.folder, "Welcome.md");
    const text = await readFile(welcome, "utf8");
    await writeFile(welcome, `${text}\nPlans live in [Garden](Garden.md).\n`);
    await treeItem(page, "Garden").click();
    await expect(linkedFrom(page).getByRole("button")).toHaveText([
      /Welcome/,
      /Winter reading/,
    ]);
  });

  await step("trashing a linking page takes it off the list", async () => {
    await treeItem(page, "Winter reading").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Move to trash" }).click();
    await expect(treeItem(page, "Winter reading")).toBeHidden();
    await expect(linkedFrom(page).getByRole("button")).toHaveText([/Welcome/]);
  });
});
