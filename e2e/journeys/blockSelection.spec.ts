import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Browser, Locator, Page } from "@playwright/test";
import { editor, openApp } from "../support/app";
import { expect, expectAccessible, test } from "../support/test";

const peas = "Planted the first peas";
const basil = "Basil went in late";
const mod = process.platform === "darwin" ? "Meta" : "Control";

function block(page: Page, text: string): Locator {
  return editor(page).locator(":scope > *", { hasText: text });
}

function selectedBlocks(page: Page): Locator {
  return editor(page).locator(".block-selected");
}

function gardenFile(folder: string): Promise<string> {
  return readFile(join(folder, "Garden.md"), "utf8");
}

async function secondPerson(browser: Browser, link: string): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    colorScheme: "dark",
  });
  const page = await context.newPage();
  await page.goto(link);
  return page;
}

async function dragFromMargin(page: Page, from: Locator, to: Locator) {
  const start = await from.boundingBox();
  const end = await to.boundingBox();
  if (start === null || end === null) throw new Error("blocks not laid out");
  await page.mouse.move(start.x - 60, start.y + 4);
  await page.mouse.down();
  await page.mouse.move(start.x - 30, start.y + 20, { steps: 4 });
  await page.mouse.move(start.x + 40, end.y + 6, { steps: 6 });
}

test("dragging a box from the margin selects whole blocks to delete", async ({
  page,
  browser,
  app,
  step,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const second = await secondPerson(browser, app.link);

  await step(
    "a box from the margin highlights the blocks it touches",
    async () => {
      await openApp(page, "/Garden");
      await openApp(second, "/Garden");
      await expect(block(second, basil)).toBeVisible();
      await dragFromMargin(page, block(page, peas), block(page, basil));
      await expect(page.locator(".block-box")).toBeVisible();
      await expect(selectedBlocks(page)).toHaveCount(2);
    },
  );

  await step(
    "letting go keeps the blocks selected, offering only a comment",
    async () => {
      await page.mouse.up();
      await expect(page.locator(".block-box")).toHaveCount(0);
      await expect(selectedBlocks(page)).toHaveCount(2);
      const bubble = page.getByRole("toolbar", { name: "Selection" });
      await expect(bubble.getByRole("button")).toHaveCount(1);
      await expect(
        bubble.getByRole("button", { name: "Comment", exact: true }),
      ).toBeVisible();
    },
  );

  await step(
    "Backspace removes them for everyone, undo brings them back",
    async () => {
      await page.keyboard.press("Backspace");
      await expect(block(page, peas)).toHaveCount(0);
      await expect(block(second, basil)).toHaveCount(0);
      await expect.poll(() => gardenFile(app.folder)).not.toContain("Basil");
      await page.keyboard.press(`${mod}+z`);
      await expect(block(second, peas)).toBeVisible();
      await expect(block(second, basil)).toBeVisible();
    },
  );

  await second.context().close();
});

test("a text drag across blocks turns into a block selection", async ({
  page,
  app,
  step,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });

  await step(
    "dragging text from one block into the next selects both",
    async () => {
      await openApp(page, "/Garden");
      const from = await block(page, "Grow enough").boundingBox();
      const to = await block(page, peas).boundingBox();
      if (from === null || to === null) throw new Error("blocks not laid out");
      await page.mouse.move(from.x + 80, from.y + 10);
      await page.mouse.down();
      await page.mouse.move(to.x + 80, to.y + 10, { steps: 8 });
      await page.mouse.up();
      await expect(selectedBlocks(page)).toHaveCount(3);
      await expectAccessible(page);
    },
  );

  await step("cut and paste moves the blocks", async () => {
    await page.keyboard.press(`${mod}+x`);
    await expect(
      editor(page).getByRole("heading", { name: "Log" }),
    ).toHaveCount(0);
    await block(page, basil).click();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.press(`${mod}+v`);
    await expect
      .poll(async () => {
        const text = await gardenFile(app.folder);
        return text.indexOf("## Log") > text.indexOf(basil);
      })
      .toBe(true);
  });
});

test("Escape selects the block being typed in, and Escape again leaves", async ({
  page,
  step,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });

  await step("Escape, then Shift+Down grows the selection", async () => {
    await openApp(page, "/Garden");
    await block(page, "Three raised beds").click();
    await page.keyboard.press("Escape");
    await expect(selectedBlocks(page)).toHaveCount(1);
    await page.keyboard.press("Shift+ArrowDown");
    await expect(selectedBlocks(page)).toHaveCount(2);
  });

  await step("Escape again clears it and moves focus out", async () => {
    await page.keyboard.press("Escape");
    await expect(selectedBlocks(page)).toHaveCount(0);
    await expect(editor(page)).not.toBeFocused();
    await page.keyboard.press("Tab");
    await expect(editor(page)).not.toBeFocused();
  });
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("a long press selects a block", async ({ page, app, step }) => {
    await step("press and hold a paragraph", async () => {
      await openApp(page, "/Garden");
      const target = block(page, basil);
      const box = await target.boundingBox();
      if (box === null) throw new Error("block not laid out");
      const at = {
        clientX: box.x + 30,
        clientY: box.y + 10,
        pointerType: "touch",
        isPrimary: true,
        bubbles: true,
      };
      await target.dispatchEvent("pointerdown", at);
      await page.waitForTimeout(700);
      await target.dispatchEvent("pointerup", at);
      await expect(selectedBlocks(page)).toHaveCount(1);
    });

    await step("Backspace deletes the held block", async () => {
      await page.keyboard.press("Backspace");
      await expect.poll(() => gardenFile(app.folder)).not.toContain("Basil");
    });
  });
});
