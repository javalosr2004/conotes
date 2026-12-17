import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  caretAtEnd,
  editor,
  openApp,
  pageTitle,
  selectText,
} from "../support/app";
import { screens } from "../support/screens";
import { expect, expectAccessible, test } from "../support/test";
import { now } from "../support/times";

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(now);
});

test("the toolbar, selection bubble and slash menu edit through the editor", async ({
  page,
  step,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const toolbar = page.getByRole("toolbar", { name: "Formatting" });
  const bubble = page.getByRole("toolbar", { name: "Selection" });

  await step(
    "selecting text shows the bubble, and Bold keeps the selection",
    async () => {
      await openApp(page, "/Garden");
      await selectText(page, "raised beds");
      await expect(bubble).toBeVisible();
      await bubble.getByRole("button", { name: "Bold" }).click();
      await expect(editor(page).locator("b, strong")).toHaveText("raised beds");
      await expect(
        bubble.getByRole("button", { name: "Bold" }),
      ).toHaveAttribute("aria-pressed", "true");
      await expect
        .poll(() => page.evaluate(() => window.getSelection()?.toString()))
        .toBe("raised beds");
      await expectAccessible(page);
    },
  );

  await step(
    "Turn into changes the block without losing the selection",
    async () => {
      await bubble.getByRole("button", { name: "Turn into" }).click();
      await page.getByRole("menuitemcheckbox", { name: "Heading 2" }).click();
      await expect(editor(page).locator("h2").first()).toContainText(
        "raised beds",
      );
      await expect
        .poll(() => page.evaluate(() => window.getSelection()?.toString()))
        .toBe("raised beds");
    },
  );

  await step(
    "Alt+F10 moves into the bubble, arrows walk it, Escape returns",
    async () => {
      await selectText(page, "raised beds");
      await page.keyboard.press("Alt+F10");
      await expect(
        bubble.getByRole("button", { name: "Turn into" }),
      ).toBeFocused();
      await page.keyboard.press("ArrowRight");
      await expect(bubble.getByRole("button", { name: "Bold" })).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(editor(page)).toBeFocused();
    },
  );

  await step("Undo in the toolbar puts it back", async () => {
    await toolbar.getByRole("button", { name: "Undo" }).click();
    await expect(editor(page).locator("p").first()).toContainText(
      "raised beds",
    );
  });

  await step(
    "typing a slash opens the block menu and Enter inserts",
    async () => {
      await caretAtEnd(page);
      await page.keyboard.press("Enter");
      await page.keyboard.type("/quo");
      const slash = page.getByRole("listbox", { name: "Insert block" });
      await expect(slash.getByRole("option")).toHaveText(["Quote"]);
      await expectAccessible(page);
      await page.keyboard.press("Enter");
      await expect(slash).toBeHidden();
      await page.keyboard.type("Patience.");
      await expect(editor(page).locator("blockquote")).toHaveText("Patience.");
    },
  );

  await step("Escape closes the slash menu and leaves the text", async () => {
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await page.keyboard.type("/h");
    const slash = page.getByRole("listbox", { name: "Insert block" });
    await expect(slash).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(slash).toBeHidden();
    await expect(editor(page)).toBeFocused();
  });

  await step(
    "a slash that matches no command says so, and Enter inserts none",
    async () => {
      const headings = await editor(page).locator("h1").count();
      await page.keyboard.press("Enter");
      await page.keyboard.type("/he");
      const slash = page.getByRole("listbox", { name: "Insert block" });
      const highlight = slash.locator(".menu-highlight");
      await expect(slash.getByRole("option").first()).toHaveText("Heading 1");
      await expect(highlight).toHaveCSS("opacity", "1");
      await page.keyboard.type("x");
      await expect(slash.getByRole("option")).toHaveText([
        "No matching command",
      ]);
      await expect(highlight).toHaveCSS("opacity", "0");
      await expectAccessible(page);
      await page.keyboard.press("Backspace");
      await expect(slash.getByRole("option").first()).toHaveText("Heading 1");
      await expect(highlight).toHaveCSS("opacity", "1");
      await page.keyboard.type("x");
      await page.keyboard.press("Enter");
      await expect(slash).toBeHidden();
      await expect(
        editor(page)
          .locator("p")
          .filter({ hasText: /^\/hex$/ }),
      ).toHaveCount(1);
      await expect(editor(page).locator("h1")).toHaveCount(headings);
    },
  );
});

test("version history previews and restores an earlier version", async ({
  page,
  app,
  step,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const dialog = page.getByRole("dialog", { name: "Version history" });
  const versions = dialog.getByRole("list", { name: "Versions" });
  const preview = dialog.getByRole("region", { name: "Preview" });

  await step("the history lists versions and previews the newest", async () => {
    await openApp(page, "/Garden");
    await page.getByRole("button", { name: "Version history" }).click();
    await expect(versions.getByRole("button")).toHaveCount(2);
    await expect(versions.getByRole("button").first()).toContainText(
      "Today, 9:05 AM",
    );
    await expect(versions.getByRole("button").first()).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(preview).toContainText("Goals");
    await expectAccessible(page);
  });

  await step("choosing yesterday's version previews it", async () => {
    await versions.getByRole("button", { name: /Dec 14/ }).click();
    await expect(preview).toContainText("Seeds are on order.");
    await expect(preview).not.toContainText("Goals");
  });

  await step("the preview scrolls from the keyboard", async () => {
    await preview.focus();
    await expect(preview).toBeFocused();
    await page.keyboard.press("PageDown");
    await expectAccessible(page);
  });

  await step(
    "Restore changes the page and the file, and keeps the old text as a version",
    async () => {
      await dialog
        .getByRole("button", { name: "Restore this version" })
        .click();
      await expect(dialog).toBeHidden();
      await expect(editor(page)).not.toContainText("Goals");
      await expect(editor(page)).toContainText("Seeds are on order.");
      await expect
        .poll(() => readFile(join(app.folder, "Garden.md"), "utf8"))
        .toContain("Seeds are on order.");
      await page.getByRole("button", { name: "Version history" }).click();
      await expect(versions.getByRole("button")).toHaveCount(3);
    },
  );
});

test("a page works at 390 with a compact outline", async ({ page, step }) => {
  await page.setViewportSize({ width: 390, height: 844 });

  await step("the page fits the screen with no sideways scroll", async () => {
    await openApp(page, "/Garden");
    await expect(pageTitle(page)).toHaveText("Garden");
    const width = await page.evaluate(
      () => document.documentElement.scrollWidth,
    );
    expect(width).toBeLessThanOrEqual(390);
    await expect(
      page.getByRole("navigation", { name: "Outline" }),
    ).toBeHidden();
    await expectAccessible(page);
  });

  await step("the outline button lists headings and jumps to one", async () => {
    await page.getByRole("button", { name: "Outline" }).click();
    await page.getByRole("menuitemcheckbox", { name: "Log" }).click();
    await expect(
      editor(page).getByRole("heading", { name: "Log" }),
    ).toBeInViewport();
  });

  await step("the toolbar stays on screen", async () => {
    const box = await page
      .getByRole("toolbar", { name: "Formatting" })
      .boundingBox();
    expect(box).not.toBeNull();
    expect(
      (box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 0) <= 390,
    ).toBe(true);
  });
});

test("the outline rail shows headings on wide screens", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/Garden");
  const rail = page.getByRole("navigation", { name: "Outline" });
  await rail.hover();
  await rail.getByRole("button", { name: "Log" }).click();
  await expect(
    editor(page).getByRole("heading", { name: "Log" }),
  ).toBeInViewport();
});

for (const screen of screens) {
  test(`search and history match their baselines at ${screen.width}`, async ({
    page,
  }) => {
    await page.setViewportSize(screen);
    await openApp(page, "/Garden");
    await page.keyboard.press("ControlOrMeta+k");
    const find = page.getByRole("dialog", { name: "Search" });
    await find.getByRole("combobox").fill("tomato");
    await expect(find.getByText("2 pages")).toBeVisible();
    await expect(page).toHaveScreenshot(`find-${screen.width}.png`, {
      maxDiffPixels: 200,
    });
    await page.keyboard.press("Escape");
    await expect(find).toBeHidden();
    await page.getByRole("button", { name: "Version history" }).click();
    const history = page.getByRole("dialog", { name: "Version history" });
    await expect(
      history.getByRole("region", { name: "Preview" }),
    ).toContainText("Goals");
    await expect(page).toHaveScreenshot(`history-${screen.width}.png`);
  });
}
