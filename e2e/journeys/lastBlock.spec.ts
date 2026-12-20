import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { editor, openApp } from "../support/app";
import { expect, test } from "../support/test";

const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 80"><rect width="200" height="80" fill="#5d8f72"/></svg>';

test("a drawing opens on a double click, closes on a click outside, and a line can follow it", async ({
  page,
  app,
  step,
}) => {
  const file = join(app.folder, "Garden.md");
  const onDisk = (): Promise<string> => readFile(file, "utf8");
  await writeFile(file, `Beds.\n\n\`\`\`svg\n${svg}\n\`\`\`\n`);
  await openApp(page, "/Garden");
  const drawing = editor(page).locator(".drawn-block .svg-canvas");
  const source = editor(page).locator(".drawn-source");
  await step("one click selects it and leaves its text closed", async () => {
    await drawing.click();
    await expect(editor(page).locator(".block-selected")).toHaveCount(1);
    await expect(source).toBeHidden();
  });

  await step("a double click opens its text", async () => {
    await drawing.dblclick();
    await expect(source).toBeVisible();
  });

  await step("a click beside the page closes it", async () => {
    const box = await drawing.boundingBox();
    const pane = await page.locator(".page-pane:visible").boundingBox();
    if (box === null || pane === null) throw new Error("Nothing to click");
    await page.mouse.click(pane.x + 12, box.y + 10);
    await expect(source).toBeHidden();
    expect(await onDisk()).not.toMatch(/```\n\n\S/);
  });

  await step("a click below it starts a line", async () => {
    await drawing.dblclick();
    const box = await editor(page).locator(".drawn-block").boundingBox();
    if (box === null) throw new Error("Nothing to click");
    await page.mouse.click(box.x + 40, box.y + box.height + 24);
    await expect(source).toBeHidden();
    await page.keyboard.type("After the drawing.");
    await expect.poll(onDisk).toMatch(/<\/svg>\n```\n\nAfter the drawing\.\n$/);
  });
});

test("the arrow down leaves a code block that ends the page", async ({
  page,
  app,
}) => {
  const file = join(app.folder, "Garden.md");
  const onDisk = (): Promise<string> => readFile(file, "utf8");
  await writeFile(file, "Beds.\n\n```js\ndig();\n```\n");
  await openApp(page, "/Garden");
  await editor(page).locator(".code-block code").click();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.type("By key.");
  await expect.poll(onDisk).toMatch(/dig\(\);\n```\n\nBy key\.\n$/);
});

test("a click far below a page that ends in a drawing starts a line", async ({
  page,
  app,
}) => {
  const file = join(app.folder, "Reading list.md");
  const onDisk = (): Promise<string> => readFile(file, "utf8");
  await writeFile(file, `Books.\n\n\`\`\`svg\n${svg}\n\`\`\`\n`);
  await page.setViewportSize({ width: 1440, height: 1200 });
  await openApp(page, "/Reading%20list");
  const box = await editor(page).locator(".drawn-block").boundingBox();
  const pane = await page.locator(".page-pane:visible").boundingBox();
  if (box === null || pane === null) throw new Error("Nothing to click");
  await page.mouse.click(box.x + 40, pane.y + pane.height - 120);
  await page.keyboard.type("Below.");
  await expect.poll(onDisk).toMatch(/<\/svg>\n```\n\nBelow\.\n$/);
});
