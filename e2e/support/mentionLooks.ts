import type { Page } from "@playwright/test";
import { selectText } from "./app";

function panel(page: Page) {
  return page.locator(".side-panel, .side-sheet");
}

function composer(page: Page) {
  return panel(page).getByRole("textbox", { name: /^Message/ });
}

async function askOnce(page: Page, text: string, reply: RegExp): Promise<void> {
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  await composer(page).fill(text);
  await composer(page).press("Enter");
  await panel(page).getByText(reply).first().waitFor();
}

export const mentionLooks: Record<string, (page: Page) => Promise<void>> = {
  inbox: async (page) => {
    await askOnce(page, "Ask before editing", /Allow/);
    await page.getByRole("button", { name: "Chat", exact: true }).click();
    await page.getByRole("button", { name: /^Inbox/ }).click();
    await page.getByRole("menu").waitFor();
  },
  "page-mention": async (page) => {
    const editor = page.locator(".page-view:not([hidden]) .conotes-prose");
    await editor.click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("@");
    await page.getByRole("listbox", { name: "Mention" }).waitFor();
  },
  "comment-mention": async (page) => {
    await selectText(page, "Ship the editor.");
    await page.getByRole("button", { name: "Comment", exact: true }).click();
    await page
      .getByRole("textbox", { name: "Comment" })
      .pressSequentially("Can @");
    await page.getByRole("listbox", { name: "Mention" }).waitFor();
  },
  "composer-commands": async (page) => {
    await askOnce(page, "Say hello", /Here is a streamed reply/);
    await composer(page).pressSequentially("/");
    await page.getByRole("listbox", { name: "Commands" }).waitFor();
  },
  "composer-no-command": async (page) => {
    await askOnce(page, "Say hello", /Here is a streamed reply/);
    await composer(page).pressSequentially("/unknown");
    await page.getByText("No matching command").waitFor();
  },
  "composer-mention": async (page) => {
    await page.getByRole("button", { name: "Chat", exact: true }).click();
    await composer(page).pressSequentially("Compare with @");
    await page
      .getByRole("listbox", { name: "Mention a page or agent" })
      .waitFor();
  },
};
