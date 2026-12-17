import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { editor, openApp, pageTitle, tree, treeItem } from "../support/app";
import { expect, expectAccessible, test } from "../support/test";

const templateId = "4a7a4c1e-2f6b-4d3a-9c1e-5b6d7e8f9a0b";

function pagesPlus(page: Page) {
  return page
    .getByRole("navigation", { name: "Workspace" })
    .getByRole("button", { name: "New page", exact: true });
}

function fileId(text: string): string | undefined {
  return /^id: (.+)$/m.exec(text)?.[1];
}

test("a page made from a template, and a page saved as one", async ({
  page,
  app,
  step,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });

  await step("with no templates the + makes a blank page at once", async () => {
    await openApp(page);
    await expect(pagesPlus(page)).not.toHaveAttribute("aria-haspopup");
  });

  await step("Save as template copies a page into Templates", async () => {
    await treeItem(page, "Reading list").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Save as template" }).click();
    await expect(treeItem(page, "Templates")).toBeVisible();
    await expect(pageTitle(page)).toHaveText("Reading list");
    const saved = await readFile(
      join(app.folder, "Templates", "Reading list.md"),
      "utf8",
    );
    expect(saved).toContain("- A field guide to garden birds");
    expect(fileId(saved)).toBeDefined();
  });

  await step("a template written on disk joins the + menu", async () => {
    await writeFile(
      join(app.folder, "Templates", "Meeting notes.md"),
      `---\nid: ${templateId}\nicon: 📝\n---\n# {{title}}\n\nDate: {{date}}\n`,
    );
    await expect(
      tree(page).getByRole("treeitem", { name: "Meeting notes" }),
    ).toBeVisible();
    await pagesPlus(page).click();
    const menu = page.getByRole("menu", { name: "New page" });
    await expect(menu.getByRole("menuitem")).toHaveText([
      "Blank page",
      "Reading list",
      "📝Meeting notes",
    ]);
    await expectAccessible(page);
  });

  await step("choosing it opens a filled copy with the icon", async () => {
    await page.getByRole("menuitem", { name: "Meeting notes" }).click();
    await expect(pageTitle(page)).toBeFocused();
    await expect(pageTitle(page)).toHaveText("Meeting notes");
    await expect(
      page.locator(".page-view:not([hidden]) .page-icon"),
    ).toHaveText("📝");
    const today = await page.evaluate(() =>
      new Intl.DateTimeFormat("en-CA").format(new Date()),
    );
    await expect(editor(page)).toContainText(`Date: ${today}`);
    await expect(
      editor(page).getByRole("heading", { name: "Meeting notes" }),
    ).toBeVisible();
    const copy = await readFile(join(app.folder, "Meeting notes.md"), "utf8");
    expect(copy).toContain("icon: 📝");
    expect(fileId(copy)).not.toBe(templateId);
  });

  await step("a blank page is still one choice away", async () => {
    await pagesPlus(page).click();
    await page.getByRole("menuitem", { name: "Blank page" }).click();
    await expect(pageTitle(page)).toBeFocused();
    await page.keyboard.type("Plain");
    await page.keyboard.press("Enter");
    await expect(treeItem(page, "Plain")).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  await step("quick find offers a new page from a template", async () => {
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByRole("combobox", { name: "Search pages" }).fill("templ");
    await page.getByRole("option", { name: /New page from template/ }).click();
    const picker = page.getByRole("combobox", { name: "Choose a template" });
    await expect(picker).toBeFocused();
    await picker.fill("read");
    await expect(page.getByRole("option")).toHaveCount(1);
    await picker.press("Enter");
    await expect(pageTitle(page)).toHaveText("Reading list");
    await expect(editor(page)).toContainText("A history of seed libraries");
    await expect(
      tree(page).getByRole("treeitem", { name: "Reading list" }),
    ).toHaveCount(3);
  });
});
