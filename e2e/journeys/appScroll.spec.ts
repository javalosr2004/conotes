import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { caretAtEnd, editor, openApp, selectText } from "../support/app";
import { sidePanel } from "../support/jobSteps";
import { askLongQuestion } from "../support/longLooks";
import { screens } from "../support/screens";
import { expect, test } from "../support/test";

test.use({ fixture: "agents" });

const items = Array.from(
  { length: 80 },
  (_, index) => `${String(index + 1)}. Step ${String(index + 1)}`,
);

async function expectOnlyPanesScroll(page: Page): Promise<void> {
  const layout = await page.evaluate(() => {
    const root = document.documentElement;
    const shell = document.querySelector(".shell")?.getBoundingClientRect();
    const sheet = document.querySelector(".side-sheet[open]");
    window.scrollTo(0, 10_000);
    sheet?.scrollTo(0, 10_000);
    return {
      scrolled: root.scrollTop,
      extraHeight: root.scrollHeight - window.innerHeight,
      shellTop: shell?.top,
      shellGap: window.innerHeight - (shell?.bottom ?? 0),
      sheetScrolled: sheet?.scrollTop ?? 0,
    };
  });
  expect(layout).toEqual({
    scrolled: 0,
    extraHeight: 0,
    shellTop: 0,
    shellGap: 0,
    sheetScrolled: 0,
  });
}

async function wheelDown(page: Page, x: number, y: number): Promise<void> {
  await page.mouse.move(x, y);
  for (let count = 0; count < 4; count += 1) {
    await page.mouse.wheel(0, 4000);
    await page.evaluate(
      () =>
        new Promise((done) => {
          requestAnimationFrame(() => requestAnimationFrame(done));
        }),
    );
  }
}

for (const screen of screens.filter(({ width }) => width !== 1024)) {
  test(`only panes scroll with a long page and a long chat at ${String(screen.width)}`, async ({
    page,
    app,
    step,
  }) => {
    const { width, height } = screen;
    const pageX = Math.min(width / 2, 600);
    await writeFile(join(app.folder, "Steps.md"), `${items.join("\n")}\n`);
    await page.setViewportSize(screen);
    await openApp(page, "/Steps");

    await step("a chat longer than the window stays in its pane", async () => {
      await askLongQuestion(page);
      const box = await sidePanel(page).locator(".composer").boundingBox();
      await wheelDown(page, (box?.x ?? 0) + 40, (box?.y ?? 0) + 20);
      await expectOnlyPanesScroll(page);
      await openApp(page, "/Steps");
    });

    await step("the slash menu reaches its last item", async () => {
      await caretAtEnd(page);
      await page.keyboard.press("Enter");
      await page.keyboard.type("/");
      const slash = page.getByRole("listbox", { name: "Insert block" });
      await expect(slash).toBeVisible();
      await wheelDown(page, pageX, height / 4);
      await expectOnlyPanesScroll(page);
      await page.keyboard.press("ArrowUp");
      const last = slash.getByRole("option").last();
      await expect(last).toHaveAttribute("aria-selected", "true");
      await expect(last).toBeInViewport({ ratio: 1 });
      await expectOnlyPanesScroll(page);
      await page.keyboard.type("quo");
      await expect(slash.getByRole("option")).toHaveText(["Quote"]);
      await expectOnlyPanesScroll(page);
      await page.keyboard.press("Escape");
    });

    await step("the toolbar, bubble and search leave it in place", async () => {
      await page
        .getByRole("toolbar", { name: "Formatting" })
        .locator(".block-button")
        .click();
      await expect(page.getByRole("menu")).toBeVisible();
      await expectOnlyPanesScroll(page);
      await page.keyboard.press("Escape");
      await selectText(page, "Step 79");
      await expect(
        page.getByRole("toolbar", { name: "Selection" }),
      ).toBeVisible();
      await expectOnlyPanesScroll(page);
      await page.keyboard.press("ControlOrMeta+k");
      await expect(page.getByRole("dialog", { name: "Search" })).toBeVisible();
      await expectOnlyPanesScroll(page);
      await page.keyboard.press("Escape");
    });

    await step("the page still scrolls in its own pane", async () => {
      await editor(page)
        .getByText("Step 1", { exact: true })
        .scrollIntoViewIfNeeded();
      await wheelDown(page, pageX, height / 2);
      await expect(
        editor(page).getByText("Step 80", { exact: true }),
      ).toBeInViewport();
      await expectOnlyPanesScroll(page);
    });
  });
}
