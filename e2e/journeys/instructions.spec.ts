import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { editor, openApp, pageTitle, tree, treeItem } from "../support/app";
import { expect, expectAccessible, test } from "../support/test";

test("agent instructions are added from the workspace menu and look different from pages", async ({
  page,
  app,
  step,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page);
  const menuButton = page.getByRole("button", { name: /Switch workspace/ });

  await step("the workspace menu adds them once", async () => {
    await menuButton.click();
    await page
      .getByRole("menuitem", { name: "Add agent instructions" })
      .click();
    await expect(pageTitle(page)).toHaveText("Agent instructions");
    await expect(
      page.getByText("Agents follow this in every chat here."),
    ).toBeVisible();
    await expect(tree(page).getByRole("treeitem").first()).toHaveAccessibleName(
      "Agent instructions",
    );
    await menuButton.click();
    await expect(
      page.getByRole("menuitem", { name: "Plugins…" }),
    ).toBeVisible();
    await expect(
      page.getByRole("menuitem", { name: "Add agent instructions" }),
    ).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expectAccessible(page);
  });

  await step("what is written there is saved in CONOTES.md", async () => {
    await editor(page).click();
    await page.keyboard.type("Use US spelling.");
    await expect
      .poll(() => readFile(join(app.folder, "CONOTES.md"), "utf8"))
      .toContain("Use US spelling.");
  });

  await step("the name is fixed", async () => {
    await expect(pageTitle(page)).toHaveAttribute("contenteditable", "false");
    await treeItem(page, "Agent instructions").click({ button: "right" });
    await expect(page.getByRole("menuitem", { name: "Rename" })).toBeDisabled();
    await page.keyboard.press("Escape");
  });

  await step("a folder's own instructions name that folder", async () => {
    await writeFile(
      join(app.folder, "Garden", "CONOTES.md"),
      "Use metric units.\n",
    );
    await treeItem(page, "Garden").press("ArrowRight");
    await treeItem(page, "Agent instructions").nth(1).click();
    await expect(
      page.getByText("Agents follow this for every page in Garden."),
    ).toBeVisible();
  });
});
