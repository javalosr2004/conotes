import type { Locator, Page } from "@playwright/test";
import { selectText } from "./app";

export function panel(page: Page): Locator {
  return page.locator(".side-panel, .side-sheet");
}

export function narrow(page: Page): boolean {
  return (page.viewportSize()?.width ?? 1440) < 760;
}

async function openChat(page: Page): Promise<void> {
  const toggle = page.getByRole("button", { name: "Chat", exact: true });
  if ((await toggle.getAttribute("aria-expanded")) !== "true") {
    await toggle.click();
  }
}

export async function ask(page: Page, text: string): Promise<void> {
  await openChat(page);
  const composer = panel(page).getByRole("textbox", { name: /^Message/ });
  await composer.fill(text);
  await composer.press("Enter");
}

async function openRoadmap(page: Page): Promise<void> {
  const root = /^\/w\/[^/]+/.exec(new URL(page.url()).pathname)?.[0] ?? "";
  if (new URL(page.url()).pathname === `${root}/Roadmap`) return;
  await page.goto(new URL(`${root}/Roadmap`, page.url()).href);
  await page.locator(".conotes-prose").first().waitFor();
}

export const agentStates: Record<string, (page: Page) => Promise<void>> = {
  chat: async (page) => {
    await ask(page, "Look something up");
    await panel(page).getByText("The report says March.").first().waitFor();
    await ask(page, "Say hello");
    await panel(page).getByText("Here is a streamed reply.").waitFor();
  },
  "live-edit": async (page) => {
    await openRoadmap(page);
    await ask(page, "Rewrite the Q1 line");
    await panel(page)
      .getByRole("region", { name: "Editing Roadmap" })
      .waitFor();
    if (narrow(page)) await page.keyboard.press("Escape");
    const caret = page.locator(".remote-caret.is-agent");
    await caret.waitFor();
    await page.locator(".reveal-caret").waitFor();
    await page.waitForTimeout(400);
  },
  "long-edit": async (page) => {
    await openRoadmap(page);
    await ask(page, "Add a Q2 section");
    await page
      .getByRole("group", { name: /Fake agent is writing/ })
      .getByText("Ship comments")
      .waitFor();
    if (narrow(page)) await page.keyboard.press("Escape");
    await page.locator(".remote-caret.is-agent").waitFor();
  },
  permission: async (page) => {
    await ask(page, "Ask before editing the roadmap");
    await panel(page)
      .getByRole("button", { name: /^Allow/ })
      .waitFor();
  },
  comments: async (page) => {
    await selectText(page, "Ship the editor.");
    await page.getByRole("button", { name: "Comment", exact: true }).click();
    await page
      .getByRole("textbox", { name: "Comment" })
      .fill("@Fake agent Add the chat to this line");
    await page
      .locator(".comment-card")
      .getByRole("button", { name: "Comment", exact: true })
      .click();
    await page.getByRole("button", { name: "Open as chat" }).waitFor();
  },
  undo: async (page) => {
    await ask(page, "Mention the chat on the roadmap");
    await panel(page).getByRole("button", { name: "Undo changes" }).click();
    await panel(page).getByText("Changes undone.").waitFor();
  },
  computers: async (page) => {
    await ask(page, "Say hello");
    await panel(page).getByText("Here is a streamed reply.").waitFor();
    if (narrow(page)) await page.keyboard.press("Escape");
    else await page.getByRole("button", { name: "Close chat" }).click();
    if (narrow(page)) {
      await page.getByRole("button", { name: "Sidebar", exact: true }).click();
    }
    await page.getByRole("button", { name: "Computers" }).click();
    await page.getByRole("dialog", { name: "Computers" }).waitFor();
  },
};
