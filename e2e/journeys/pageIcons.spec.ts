import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { openApp, pageTitle, tabs, treeItem } from "../support/app";
import { expect, expectAccessible, test } from "../support/test";

function picker(page: Page) {
  return page.getByRole("dialog", { name: "Page icon" });
}

function emojiIn(page: Page, name: string) {
  return {
    tree: treeItem(page, name).locator(".page-emoji"),
    tab: tabs(page).getByRole("button", { name }).locator(".page-emoji"),
    page: page.locator(".page-view:not([hidden]) .page-icon"),
  };
}

test("a new page from the Pages header gets an icon that follows its file", async ({
  page,
  app,
  step,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const file = join(app.folder, "Seed swap.md");

  await step("the + next to Pages opens a new page, title ready", async () => {
    await openApp(page);
    await page
      .getByRole("navigation", { name: "Workspace" })
      .getByRole("button", { name: "New page", exact: true })
      .click();
    await expect(pageTitle(page)).toBeFocused();
    await page.keyboard.type("Seed swap");
    await page.keyboard.press("Enter");
    await expect(treeItem(page, "Seed swap")).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  await step("Add icon opens the picker and Escape closes it", async () => {
    await pageTitle(page).hover();
    const add = page.getByRole("button", { name: "Add icon" });
    await expect(add).toHaveCSS("opacity", "1");
    await add.click();
    await expect(picker(page).getByRole("textbox")).toBeFocused();
    await expectAccessible(page);
    await page.keyboard.press("Escape");
    await expect(picker(page)).toHaveCount(0);
    await expect(add).toBeFocused();
  });

  await step(
    "picking an emoji shows it in the tree, tab and page",
    async () => {
      await page.getByRole("button", { name: "Add icon" }).click();
      await picker(page).getByRole("button", { name: "🌱" }).click();
      const shown = emojiIn(page, "Seed swap");
      await expect(shown.page).toHaveText("🌱");
      await expect(shown.tree).toHaveText("🌱");
      await expect(shown.tab).toHaveText("🌱");
      await expect.poll(() => readFile(file, "utf8")).toMatch(/^icon: 🌱$/m);
    },
  );

  await step("an icon set in the file on disk shows up live", async () => {
    const text = await readFile(file, "utf8");
    await writeFile(
      file,
      `${text.replace("icon: 🌱", "icon: 🍅")}\n[Seed swap](Seed%20swap.md)\n`,
    );
    const shown = emojiIn(page, "Seed swap");
    await expect(shown.tree).toHaveText("🍅");
    await expect(shown.tab).toHaveText("🍅");
    await expect(shown.page).toHaveText("🍅");
    await expect(
      page.locator(".page-view:not([hidden]) .page-chip"),
    ).toHaveAttribute("data-icon", "🍅");
  });

  await step("a typed emoji is checked, and Remove clears it", async () => {
    await page.getByRole("button", { name: "Change icon 🍅" }).click();
    const field = picker(page).getByRole("textbox", { name: "Emoji" });
    await field.fill("seed");
    await field.press("Enter");
    await expect(picker(page).getByText("Use a single emoji")).toBeVisible();
    await field.fill("🐝");
    await field.press("Enter");
    await expect(emojiIn(page, "Seed swap").tree).toHaveText("🐝");
    await page.getByRole("button", { name: "Change icon 🐝" }).click();
    await picker(page).getByRole("button", { name: "Remove" }).click();
    await expect(emojiIn(page, "Seed swap").tree).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Add icon" })).toBeAttached();
    await expect.poll(() => readFile(file, "utf8")).not.toMatch(/^icon:/m);
  });
});
