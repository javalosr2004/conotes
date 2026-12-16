import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { caretAtEnd, editor, openApp } from "../support/app";
import { expect, expectAccessible, test } from "../support/test";

function codeText(page: Page): Promise<string> {
  return editor(page).locator(".code-block code").innerText();
}

function proseFocused(page: Page): Promise<boolean> {
  return page.evaluate(
    () => document.activeElement?.closest(".conotes-prose") !== null,
  );
}

test("Tab indents code, the language has its own key, Escape leaves", async ({
  page,
  app,
  step,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const mod = process.platform === "darwin" ? "Meta" : "Control";

  await step(
    "Tab and Shift+Tab indent and outdent in a code block",
    async () => {
      await openApp(page, "/Garden");
      await caretAtEnd(page);
      await page.keyboard.press("Enter");
      await page.keyboard.type("``` ");
      await page.keyboard.type("if (ripe) {");
      await page.keyboard.press("Enter");
      await page.keyboard.press("Tab");
      await page.keyboard.type("pick();");
      await page.keyboard.press("Enter");
      await page.keyboard.type("}");
      await expect.poll(() => codeText(page)).toBe("if (ripe) {\n  pick();\n}");
      expect(await proseFocused(page)).toBe(true);
      await page.keyboard.press("ArrowUp");
      await page.keyboard.press("Shift+Tab");
      await expect.poll(() => codeText(page)).toBe("if (ripe) {\npick();\n}");
      await page.keyboard.press("Tab");
    },
  );

  await step("the language field opens with its shortcut", async () => {
    const language = page.getByRole("textbox", { name: "Code language" });
    await expect(language).toHaveAttribute("tabindex", "-1");
    await page.keyboard.press(`${mod}+Alt+L`);
    await expect(language).toBeFocused();
    await page.keyboard.type("js");
    await page.keyboard.press("Enter");
    expect(await proseFocused(page)).toBe(true);
    await expect(language).toHaveValue("js");
  });

  await step(
    "Escape selects the block, and again leaves the editor",
    async () => {
      await page.keyboard.press("Escape");
      await expect(
        editor(page).locator(".code-block.ProseMirror-selectednode"),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      expect(await proseFocused(page)).toBe(false);
      await expectAccessible(page);
    },
  );

  await step(
    "the file keeps the indented code under its language",
    async () => {
      await expect
        .poll(() => readFile(join(app.folder, "Garden.md"), "utf8"))
        .toContain("```js\nif (ripe) {\n  pick();\n}\n```");
    },
  );
});
