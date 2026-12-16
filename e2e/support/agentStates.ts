import type { Page } from "@playwright/test";

function panel(page: Page) {
  return page.locator('[aria-label="Agents and comments"]');
}

function narrow(page: Page): boolean {
  return (page.viewportSize()?.width ?? 1440) < 760;
}

async function openChat(page: Page): Promise<void> {
  const toggle = page.getByRole("button", { name: "Chat and comments" });
  if ((await toggle.getAttribute("aria-expanded")) !== "true") {
    await toggle.click();
  }
  await panel(page).getByRole("tab", { name: "Chat" }).click();
}

async function ask(page: Page, text: string): Promise<void> {
  await openChat(page);
  const composer = panel(page).getByRole("textbox", { name: /^Message/ });
  await composer.fill(text);
  await composer.press("Enter");
}

async function selectText(page: Page, wanted: string): Promise<void> {
  await page
    .getByRole("textbox", { name: "Page content" })
    .evaluate((element, text) => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const at = node.textContent?.indexOf(text) ?? -1;
        if (at === -1) continue;
        if (element instanceof HTMLElement) element.focus();
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + text.length);
        window.getSelection()?.removeAllRanges();
        window.getSelection()?.addRange(range);
        return;
      }
    }, wanted);
}

async function openRoadmap(page: Page): Promise<void> {
  if (new URL(page.url()).pathname === "/Roadmap") return;
  await page.goto(new URL("/Roadmap", page.url()).href);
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
      .fill("Add the chat to this line");
    await page.getByRole("button", { name: "Send to agent" }).click();
    await page.getByText("Sent to Fake agent").waitFor();
    await panel(page)
      .getByRole("tab", { name: /Comments/ })
      .click();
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
    else await page.getByRole("button", { name: "Close panel" }).click();
    if (narrow(page)) {
      await page.getByRole("button", { name: "Sidebar", exact: true }).click();
    }
    await page.getByRole("button", { name: "Computers" }).click();
    await page.getByRole("dialog", { name: "Computers" }).waitFor();
  },
};
