import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Browser, Locator, Page } from "@playwright/test";
import { editor, openApp } from "../support/app";
import { expect, expectAccessible, test } from "../support/test";

const planPath = "/Garden/Planting%20plan";

function planFile(folder: string): string {
  return join(folder, "Garden", "Planting plan.md");
}

function table(page: Page): Locator {
  return editor(page).locator("table");
}

function cell(page: Page, row: number, column: number): Locator {
  return table(page).locator("tr").nth(row).locator("th, td").nth(column);
}

function cellText(page: Page, row: number, column: number): Promise<string> {
  return cell(page, row, column).evaluate((element) => {
    const copy = element.cloneNode(true);
    if (!(copy instanceof HTMLElement)) return "";
    for (const caret of copy.querySelectorAll(".remote-caret")) caret.remove();
    return copy.textContent;
  });
}

interface TableLook {
  gapCursors: number;
  rowWidths: number[];
  wrongBackgrounds: string[];
}

function tableLook(page: Page): Promise<TableLook> {
  return table(page).evaluate((element) => {
    const rows = [...element.querySelectorAll("tr")];
    const wrong: string[] = [];
    for (const cell of element.querySelectorAll("th, td")) {
      const background = getComputedStyle(cell).backgroundColor;
      const expected =
        cell.tagName === "TH" ? "rgb(26, 26, 26)" : "rgba(0, 0, 0, 0)";
      if (background !== expected) {
        wrong.push(`${cell.textContent}: ${background}`);
      }
    }
    return {
      gapCursors: element.querySelectorAll(".ProseMirror-gapcursor").length,
      rowWidths: rows.map((row) => row.children.length),
      wrongBackgrounds: wrong,
    };
  });
}

async function gfmRows(folder: string): Promise<string[][]> {
  const text = await readFile(planFile(folder), "utf8");
  return text
    .split("\n")
    .filter((line) => line.startsWith("|"))
    .map((line) =>
      line
        .slice(1, -1)
        .split("|")
        .map((part) => part.trim()),
    );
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

test("arrow keys only move the caret and every cell keeps its look", async ({
  page,
  step,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const keys = [
    ...Array<string>(14).fill("ArrowRight"),
    "ArrowDown",
    ...Array<string>(8).fill("ArrowLeft"),
    "ArrowUp",
    "ArrowUp",
  ];

  await step("walking the table with arrows changes nothing", async () => {
    await openApp(page, planPath);
    await cell(page, 0, 0).click();
    const before = await table(page).innerText();
    for (const key of keys) {
      await page.keyboard.press(key);
      expect(await tableLook(page), key).toEqual({
        gapCursors: 0,
        rowWidths: [3, 3, 3, 3],
        wrongBackgrounds: [],
      });
    }
    expect(await table(page).innerText()).toBe(before);
  });
});

test("Tab walks every cell and adds a row from the last one", async ({
  page,
  app,
  step,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });

  await step("Tab moves cell by cell, then a new row", async () => {
    await openApp(page, planPath);
    await cell(page, 0, 0).click();
    for (let count = 0; count < 11; count += 1) {
      await page.keyboard.press("Tab");
    }
    await page.keyboard.press("End");
    await page.keyboard.type(" and beans");
    await expect(cell(page, 3, 2)).toHaveText("Squash and beans");
    await page.keyboard.press("Tab");
    await page.keyboard.type("D");
    await expect(cell(page, 4, 0)).toHaveText("D");
    expect((await tableLook(page)).rowWidths).toEqual([3, 3, 3, 3, 3]);
  });

  await step("the file holds a valid table with the new row", async () => {
    await expect.poll(() => gfmRows(app.folder)).toHaveLength(6);
    const rows = await gfmRows(app.folder);
    expect(rows.every((row) => row.length === 3)).toBe(true);
    expect(rows[1]?.every((part) => /^:?-+:?$/.test(part))).toBe(true);
    expect(rows[5]?.[0]).toBe("D");
  });
});

test("rows and columns are added and arranged from clear controls", async ({
  page,
  browser,
  app,
  step,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const second = await secondPerson(browser, app.url);
  const tableMenu = page.getByRole("button", { name: "Table" });

  await step(
    "the edge bar adds a column, seen by the other person",
    async () => {
      await openApp(page, planPath);
      await openApp(second, planPath);
      await table(page).hover();
      await page.getByRole("button", { name: "Add column" }).click();
      await page.keyboard.type("Fall");
      await expect.poll(() => cellText(second, 0, 3)).toBe("Fall");
      expect((await tableLook(second)).rowWidths).toEqual([4, 4, 4, 4]);
    },
  );

  await step("the Table menu inserts and moves rows", async () => {
    await cell(page, 2, 0).click();
    await tableMenu.click();
    await expect(
      page.getByRole("menuitem", { name: "Insert row above" }),
    ).toBeVisible();
    await expectAccessible(page);
    await page.getByRole("menuitem", { name: "Insert row above" }).click();
    await page.keyboard.type("A2");
    await tableMenu.click();
    await page.getByRole("menuitem", { name: "Move row down" }).click();
    await expect.poll(() => cellText(second, 2, 0)).toBe("B");
    await expect.poll(() => cellText(second, 3, 0)).toBe("A2");
  });

  await step("the header row cannot move or get a row above", async () => {
    await cell(page, 0, 1).click();
    await tableMenu.click();
    await expect(
      page.getByRole("menuitem", { name: "Insert row above" }),
    ).toBeDisabled();
    await expect(
      page.getByRole("menuitem", { name: "Move row down" }),
    ).toBeDisabled();
    await page.keyboard.press("Escape");
  });

  await step("the file is a valid table with every change", async () => {
    await expect
      .poll(async () => (await gfmRows(app.folder)).map((row) => row[0]))
      .toEqual(["Bed", "---", "A", "B", "A2", "C"]);
    const rows = await gfmRows(app.folder);
    expect(rows.every((row) => row.length === 4)).toBe(true);
    expect(rows[0]?.[3]).toBe("Fall");
  });

  await second.context().close();
});

test("on a phone, tapping into a table shows its add bars", async ({
  page,
  step,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });

  await step("tap a cell, then tap Add row", async () => {
    await openApp(page, planPath);
    await cell(page, 1, 1).click();
    const addRow = page.getByRole("button", { name: "Add row" });
    await expect(addRow).toBeVisible();
    await addRow.click();
    expect((await tableLook(page)).rowWidths).toEqual([3, 3, 3, 3, 3]);
    await page.keyboard.type("E");
    await expect(cell(page, 4, 0)).toHaveText("E");
  });
});

test("on a phone, the Add column bar stays at the right edge of a wide table", async ({
  page,
  step,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const addColumn = page.getByRole("button", { name: "Add column" });

  await step("add columns until the table scrolls", async () => {
    await openApp(page, planPath);
    await cell(page, 0, 0).click();
    for (const columns of [4, 5]) {
      await addColumn.click();
      await expect(table(page).locator("th")).toHaveCount(columns);
    }
  });

  await step("the bar sits just past the last column", async () => {
    const last = await cell(page, 0, 4).boundingBox();
    const bar = await addColumn.boundingBox();
    const gap = (bar?.x ?? 0) - ((last?.x ?? 0) + (last?.width ?? 0));
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThan(10);
  });
});
