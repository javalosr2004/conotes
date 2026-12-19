import type { Page } from "@playwright/test";
import { editor, pasteText } from "./app";

export async function wikiNotes(page: Page): Promise<void> {
  const content = editor(page);
  await content.evaluate((host) => {
    host.focus();
    const selection = window.getSelection();
    selection?.selectAllChildren(host);
    document.dispatchEvent(new Event("selectionchange"));
  });
  await pasteText(
    page,
    [
      "Start with the [[Garden|garden notes]] and check the [[Planting plan|planting plan]] before ordering seeds.",
      "## Along the south fence",
      "![[beds.svg|Raised beds A, B and C]]",
      "![[Garden#Log|From the garden log]]",
      "## Next season",
      "Try a second sowing of peas in bed A.",
    ].join("\n\n"),
  );
  await content.locator(".image[data-state=ready]").waitFor();
  await content
    .locator(".note-embed-body")
    .getByText(/first peas/)
    .waitFor();
  await content.evaluate((element) => {
    element.blur();
  });
  await page.mouse.move(0, 0);
}

export async function wikiPicker(page: Page): Promise<void> {
  await wikiNotes(page);
  const last = editor(page).locator(":scope > p").last();
  await last.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" See [[");
  await page.getByRole("listbox", { name: "Link to a page or file" }).waitFor();
}
