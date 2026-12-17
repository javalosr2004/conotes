import type { Locator, Page } from "@playwright/test";
import { expect } from "./test";

export async function openApp(page: Page, path = "/"): Promise<void> {
  await page.goto(path.replace(/^\//, ""));
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await expect(
    page.getByRole("textbox", { name: "Page content" }),
  ).toBeVisible();
}

export function editor(page: Page): Locator {
  return page.getByRole("textbox", { name: "Page content" });
}

export function pageTitle(page: Page): Locator {
  return page.locator(".page-view:not([hidden]) .conotes-title");
}

export function tree(page: Page): Locator {
  return page.getByRole("tree", { name: "Pages" });
}

export function treeItem(page: Page, name: string): Locator {
  return tree(page).getByRole("treeitem", { name, exact: true });
}

export async function treeNames(page: Page): Promise<string[]> {
  return tree(page)
    .getByRole("treeitem")
    .evaluateAll((items) =>
      items.map((item) => item.getAttribute("aria-label") ?? ""),
    );
}

export function tabs(page: Page): Locator {
  return page.getByRole("navigation", { name: "Open pages" });
}

export async function selectText(page: Page, text: string): Promise<void> {
  await editor(page).evaluate((element, wanted) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (
      let node = walker.nextNode();
      node !== null;
      node = walker.nextNode()
    ) {
      const at = node.textContent?.indexOf(wanted) ?? -1;
      if (at === -1) continue;
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + wanted.length);
      if (element instanceof HTMLElement) element.focus();
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      document.dispatchEvent(new Event("selectionchange"));
      return;
    }
    throw new Error(`No text ${wanted}`);
  }, text);
}

export async function caretAtEnd(page: Page): Promise<void> {
  await editor(page).evaluate((element) => {
    if (element instanceof HTMLElement) element.focus();
    const range = document.createRange();
    range.selectNodeContents(element);
    range.collapse(false);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
  });
}

export async function pasteText(page: Page, text: string): Promise<void> {
  await editor(page).evaluate((element, pasted) => {
    const data = new DataTransfer();
    data.setData("text/plain", pasted);
    element.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
  }, text);
}

export async function linkFromReadingList(page: Page): Promise<void> {
  await caretAtEnd(page);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await pasteText(page, "Seeds for [the garden](Garden.md) beds.");
  await expect(editor(page)).toContainText("Seeds for the garden beds.");
}
