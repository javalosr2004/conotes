import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Browser, Page } from "@playwright/test";
import { caretAtEnd, editor, openApp, tabs, treeItem } from "../support/app";
import { expect, test } from "../support/test";

async function secondPerson(browser: Browser, link: string): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width: 1024, height: 768 },
    colorScheme: "dark",
  });
  const page = await context.newPage();
  await page.goto(link);
  return page;
}

function textWithoutCarets(element: Element): string {
  const copy = element.cloneNode(true);
  if (!(copy instanceof Element)) return "";
  for (const caret of copy.querySelectorAll(".remote-caret")) caret.remove();
  return copy.textContent;
}

function proseText(page: Page): Promise<string> {
  return editor(page).evaluate(textWithoutCarets);
}

function blockText(page: Page, selector: string): Promise<string> {
  return editor(page).locator(selector).first().evaluate(textWithoutCarets);
}

function codeText(page: Page): Promise<string> {
  return blockText(page, ".code-block code");
}

async function expectSamePage(first: Page, second: Page): Promise<void> {
  await expect
    .poll(async () => {
      const [a, b] = await Promise.all([proseText(first), proseText(second)]);
      return a === b ? a : `${a}\n≠\n${b}`;
    })
    .not.toContain("≠");
}

async function caretAtCodeStart(page: Page): Promise<void> {
  await editor(page)
    .locator(".code-block code")
    .evaluate((code) => {
      const range = document.createRange();
      range.selectNodeContents(code);
      range.collapse(true);
      const prose = code.closest(".conotes-prose");
      if (prose instanceof HTMLElement) prose.focus();
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      document.dispatchEvent(new Event("selectionchange"));
    });
}

test("two people typing in a code block and its language converge", async ({
  page,
  browser,
  app,
  step,
}) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  const second = await secondPerson(browser, app.link);

  await step("one person adds a code block, the other sees it", async () => {
    await openApp(page, "/Garden");
    await openApp(second, "/Garden");
    await caretAtEnd(page);
    await page.keyboard.press("Enter");
    await page.keyboard.type("``` ");
    await page.keyboard.type("let a = 1;");
    await expect.poll(() => codeText(second)).toBe("let a = 1;");
  });

  await step("both type in the code at once and converge", async () => {
    await caretAtCodeStart(second);
    await Promise.all([
      page.keyboard.type(" let b = 2;", { delay: 20 }),
      second.keyboard.type("let c = 3; ", { delay: 20 }),
    ]);
    await expectSamePage(page, second);
    for (const each of [page, second]) {
      await expect.poll(() => codeText(each)).toContain("let b = 2;");
      await expect.poll(() => codeText(each)).toContain("let c = 3;");
    }
  });

  await step("both change the language and agree on it", async () => {
    await page.getByRole("textbox", { name: "Code language" }).fill("js");
    await page.getByRole("textbox", { name: "Code language" }).press("Enter");
    await expect(
      second.getByRole("textbox", { name: "Code language" }),
    ).toHaveValue("js");
    await second
      .getByRole("textbox", { name: "Code language" })
      .fill("typescript");
    await second.getByRole("textbox", { name: "Code language" }).press("Enter");
    await page.keyboard.type(" let d = 4;", { delay: 20 });
    for (const each of [page, second]) {
      await expect(
        each.getByRole("textbox", { name: "Code language" }),
      ).toHaveValue("typescript");
    }
    await expectSamePage(page, second);
  });

  await step("the file holds the fence with its language", async () => {
    await expect
      .poll(() => readFile(join(app.folder, "Garden.md"), "utf8"))
      .toMatch(/```typescript\n.*let d = 4;.*\n```/);
  });

  await second.context().close();
});

const blocks = [
  "- [ ] Order seeds",
  "<details>\n<summary>Notes</summary>\n\nWater at dawn.\n\n</details>",
  "| Crop | Bed |\n| --- | --- |\n| Peas | North |",
].join("\n\n");

test("two people editing a task list, a toggle and a table converge", async ({
  page,
  browser,
  app,
  step,
}) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  const garden = join(app.folder, "Garden.md");
  await writeFile(garden, `${await readFile(garden, "utf8")}\n${blocks}\n`);
  const second = await secondPerson(browser, app.link);

  await step("both open a page with a task, a toggle and a table", async () => {
    await openApp(page, "/Garden");
    await openApp(second, "/Garden");
    for (const each of [page, second]) {
      await expect(editor(each).locator("table")).toBeVisible();
    }
  });

  await step("both edit those blocks at once and converge", async () => {
    const cells = (each: Page) => editor(each).locator("th, td");
    await cells(page).nth(2).click();
    await cells(second).nth(3).click();
    await page.keyboard.press("End");
    await second.keyboard.press("End");
    await Promise.all([
      page.keyboard.type(" and beans", { delay: 20 }),
      second.keyboard.type(" side", { delay: 20 }),
    ]);
    await second.getByRole("checkbox").first().click();
    await editor(second).locator(".toggle-summary").click();
    await second.keyboard.press("End");
    await second.keyboard.type(" for May");
    for (const each of [page, second]) {
      await expect.poll(() => blockText(each, "td")).toBe("Peas and beans");
      await expect.poll(() => blockText(each, "td + td")).toBe("North side");
      await expect(each.getByRole("checkbox").first()).toBeChecked();
      await expect
        .poll(() => blockText(each, ".toggle-summary"))
        .toBe("Notes for May");
    }
    await expectSamePage(page, second);
  });

  await step("the file holds them as Markdown", async () => {
    await expect
      .poll(() => readFile(join(app.folder, "Garden.md"), "utf8"))
      .toContain("- [x] Order seeds");
    const saved = await readFile(join(app.folder, "Garden.md"), "utf8");
    expect(saved).toContain("<summary>Notes for May</summary>");
    expect(saved).toMatch(/\| Peas and beans +\| North side +\|/);
  });

  await second.context().close();
});

test("a person who opens a page just as the last one leaves still edits it live", async ({
  page,
  browser,
  app,
  step,
}) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  const second = await secondPerson(browser, app.link);
  await openApp(page, "/Garden");
  await openApp(second, "/Welcome");

  await step("the first closes Garden as the second opens it", async () => {
    await caretAtEnd(page);
    await page.keyboard.type(" Last words.");
    await Promise.all([
      tabs(page).getByRole("button", { name: "Close Garden" }).click(),
      treeItem(second, "Garden").click(),
    ]);
    await expect.poll(() => proseText(second)).toContain("Last words.");
  });

  await step("the second's typing reaches the file and the first", async () => {
    await caretAtEnd(second);
    await second.keyboard.type(" Joined in time.");
    await expect
      .poll(() => readFile(join(app.folder, "Garden.md"), "utf8"))
      .toContain("Last words. Joined in time.");
    await treeItem(page, "Garden").click();
    await expect.poll(() => proseText(page)).toContain("Joined in time.");
  });

  await second.context().close();
});
