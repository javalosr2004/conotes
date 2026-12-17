import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import {
  caretAtEnd,
  editor,
  openApp,
  pageTitle,
  tabs,
  treeItem,
} from "../support/app";
import { expect, test } from "../support/test";

const gardenFile = (folder: string): string => join(folder, "Garden.md");

async function caretAfter(page: Page, text: string): Promise<void> {
  await editor(page).evaluate((element, wanted) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.textContent?.indexOf(wanted) ?? -1;
      if (at === -1) continue;
      if (element instanceof HTMLElement) element.focus();
      const range = document.createRange();
      range.setStart(node, at + wanted.length);
      range.collapse(true);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      document.dispatchEvent(new Event("selectionchange"));
      return;
    }
    throw new Error(`No text ${wanted}`);
  }, text);
}

test("two people typing at once end with the same page, saved to disk", async ({
  page,
  browser,
  app,
  step,
}) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  const other = await browser.newContext({
    viewport: { width: 1024, height: 768 },
    colorScheme: "dark",
  });
  const second = await other.newPage();
  await second.goto(app.link);

  await step("both open the Garden page", async () => {
    await openApp(page, "/Garden");
    await openApp(second, "/Garden");
  });

  await step("both type at the same time in different places", async () => {
    await caretAfter(page, "twice a week.");
    await caretAtEnd(second);
    await Promise.all([
      page.keyboard.type(" Mulch in May.", { delay: 15 }),
      second.keyboard.type(" Peas did well.", { delay: 15 }),
    ]);
  });

  await step("both pages converge on the same text", async () => {
    for (const each of [page, second]) {
      await expect(editor(each)).toContainText("twice a week. Mulch in May.");
      await expect(editor(each)).toContainText("warmed up. Peas did well.");
    }
    const texts = await Promise.all(
      [page, second].map((each) =>
        editor(each).evaluate((element) => {
          const copy = element.cloneNode(true);
          if (!(copy instanceof Element)) return "";
          for (const caret of copy.querySelectorAll(".remote-caret")) {
            caret.remove();
          }
          return copy.textContent;
        }),
      ),
    );
    expect(texts[0]).toBe(texts[1]);
  });

  await step("the file on disk has both edits after the save", async () => {
    await expect
      .poll(() => readFile(gardenFile(app.folder), "utf8"))
      .toContain("twice a week. Mulch in May.");
    const saved = await readFile(gardenFile(app.folder), "utf8");
    expect(saved).toContain("warmed up. Peas did well.");
  });

  await other.close();
});

test("a change written to the file appears live without a reload", async ({
  page,
  app,
  step,
}) => {
  await page.setViewportSize({ width: 1024, height: 768 });

  await step("the Garden page is open", async () => {
    await openApp(page, "/Garden");
    await page.evaluate(() => {
      document.documentElement.dataset.marker = "kept";
    });
  });

  await step("another program rewrites the file", async () => {
    const before = await readFile(gardenFile(app.folder), "utf8");
    await writeFile(
      gardenFile(app.folder),
      before.replace("Three raised beds", "Four raised beds"),
    );
  });

  await step("the page shows the new text in place", async () => {
    await expect(editor(page)).toContainText("Four raised beds");
    await expect(page.locator("html")).toHaveAttribute("data-marker", "kept");
  });
});

test("switching tabs and making pages never reloads the app", async ({
  page,
  step,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const marker = () =>
    page.evaluate(() => document.documentElement.dataset.marker ?? "gone");

  await step("the app is open with a marker on the window", async () => {
    await openApp(page);
    await page.evaluate(() => {
      document.documentElement.dataset.marker = "kept";
    });
  });

  await step("opening and switching tabs keeps the window", async () => {
    await treeItem(page, "Garden").click();
    await treeItem(page, "Reading list").click();
    await tabs(page)
      .getByRole("button", { name: "Welcome", exact: true })
      .click();
    await tabs(page)
      .getByRole("button", { name: "Garden", exact: true })
      .click();
    await expect(pageTitle(page)).toHaveText("Garden");
    expect(await marker()).toBe("kept");
  });

  await step("new pages open in place and keep the window", async () => {
    await page
      .getByRole("button", { name: "New page", exact: true })
      .first()
      .click();
    await expect(pageTitle(page)).toBeFocused();
    await page.keyboard.type("Compost");
    await page.keyboard.press("Enter");
    await expect(treeItem(page, "Compost")).toHaveAttribute(
      "aria-current",
      "page",
    );
    await treeItem(page, "Garden").click({ button: "right" });
    await page.getByRole("menuitem", { name: "New page inside" }).click();
    await expect(pageTitle(page)).toBeFocused();
    await page.keyboard.type("Seedlings");
    await page.keyboard.press("Enter");
    await expect(treeItem(page, "Seedlings")).toBeVisible();
    await expect(page).toHaveURL(/\/Garden\/Seedlings$/);
    expect(await marker()).toBe("kept");
  });
});
