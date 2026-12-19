import type { Page } from "@playwright/test";
import { selectText } from "./app";
import { explainInThread } from "./fakeAgent";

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

async function mentionOnPage(page: Page): Promise<void> {
  const editor = page.locator(".page-view:not([hidden]) .conotes-prose");
  await editor.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("@Fake");
  await page.getByRole("listbox", { name: "Mention" }).waitFor();
  await page.keyboard.press("Enter");
  await page.keyboard.type("answer in the thread");
  await page.keyboard.press("Enter");
  await page
    .getByRole("button", { name: /open comment. Show the next one/ })
    .click();
  await page.getByText("Hello from the thread.").first().waitFor();
}

async function explainPlan(page: Page): Promise<void> {
  await selectText(page, "Ship the editor.");
  await page.getByRole("button", { name: "Comment", exact: true }).click();
  const field = page.getByRole("textbox", { name: "Comment" });
  await field.pressSequentially("@Fake");
  await page.getByRole("listbox", { name: "Mention" }).waitFor();
  await field.press("Enter");
  await field.pressSequentially(explainInThread);
  await field.press("ControlOrMeta+Enter");
  await page.locator('[data-live="true"] li').first().waitFor();
}

export const mentionLooks: Record<string, (page: Page) => Promise<void>> = {
  inbox: async (page) => {
    await askOnce(page, "Ask before editing", /Allow/);
    await page.getByRole("button", { name: "Close chat" }).click();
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
  "pending-mention": async (page) => {
    const editor = page.locator(".page-view:not([hidden]) .conotes-prose");
    await editor.click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("@Fake");
    await page.getByRole("listbox", { name: "Mention" }).waitFor();
    await page.keyboard.press("Enter");
    await page.keyboard.type("tidy this table");
    await editor.locator(".mention-hint").waitFor();
  },
  "thread-live": explainPlan,
  "thread-answer": async (page) => {
    await explainPlan(page);
    await page.locator('[data-live="true"]').waitFor({ state: "detached" });
  },
  "thread-notice": async (page) => {
    await explainPlan(page);
    await page.getByRole("button", { name: "Close comment" }).click();
    await page.getByRole("button", { name: "Open thread" }).waitFor();
  },
  "thread-chat": mentionOnPage,
  "chat-list": async (page) => {
    await askOnce(page, "Say hello", /Here is a streamed reply/);
    await page.getByRole("button", { name: "Close chat" }).click();
    await mentionOnPage(page);
    await page.getByRole("button", { name: "Chat", exact: true }).click();
    await panel(page).getByRole("button", { name: "All chats" }).click();
    await panel(page).getByRole("list", { name: "Chats" }).waitFor();
  },
  "comment-mention": async (page) => {
    await selectText(page, "Ship the editor.");
    await page.getByRole("button", { name: "Comment", exact: true }).click();
    await page
      .getByRole("textbox", { name: "Comment" })
      .pressSequentially("Can @");
    await page.getByRole("listbox", { name: "Mention" }).waitFor();
  },
  "current-chat": async (page) => {
    await askOnce(page, "Say hello", /Here is a streamed reply/);
    await page.getByRole("button", { name: "Close chat" }).click();
    await selectText(page, "Ship the editor.");
    await page.getByRole("button", { name: "Comment", exact: true }).click();
    await page.getByRole("textbox", { name: "Comment" }).pressSequentially("@");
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
