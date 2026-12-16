import type { Locator, Page } from "@playwright/test";
import { editor, openApp } from "../support/app";
import { expect, expectAccessible, test } from "../support/test";

const waitingForIntegration =
  "Needs the phase 2 server and runtime with the fake agent connected; enable at integration.";

test.use({ fixture: "agents" });

function chatPanel(page: Page): Locator {
  return page.getByRole("complementary", { name: "Agents and comments" });
}

function composer(page: Page): Locator {
  return chatPanel(page).getByRole("textbox", { name: /^Message/ });
}

async function openChat(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Chat with agents" }).click();
  await expect(composer(page)).toBeVisible();
}

async function ask(page: Page, text: string): Promise<void> {
  await composer(page).fill(text);
  await composer(page).press("Enter");
}

async function selectText(page: Page, wanted: string): Promise<void> {
  await editor(page).evaluate((element, text) => {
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
    throw new Error(`No text ${text}`);
  }, wanted);
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
});

test("two chats run at once and each keeps its own reply", async ({
  page,
  step,
}) => {
  test.fixme(true, waitingForIntegration);
  await openApp(page, "/Roadmap");
  await openChat(page);

  await step("the first chat starts a slow turn", async () => {
    await ask(page, "Think about the roadmap for a while");
    await expect(chatPanel(page).getByText("is working")).toBeVisible();
  });

  await step("a second chat replies while the first still runs", async () => {
    await chatPanel(page).getByRole("button", { name: "New chat" }).click();
    await ask(page, "Say hello");
    await expect(
      chatPanel(page).getByText("Here is a streamed reply."),
    ).toBeVisible();
  });

  await step("the chat list shows one working and one idle", async () => {
    await chatPanel(page).getByRole("button", { name: "All chats" }).click();
    const chats = chatPanel(page).getByRole("list", { name: "Chats" });
    await expect(chats.getByRole("listitem")).toHaveCount(2);
    await expect(chats.getByText("Working")).toHaveCount(1);
    await expectAccessible(page);
  });

  await step("the first chat is stopped from its own view", async () => {
    await chatPanel(page)
      .getByRole("button", { name: /Think about the roadmap/ })
      .click();
    await chatPanel(page).getByRole("button", { name: "Stop" }).first().click();
    await expect(chatPanel(page).getByText("Stopped.")).toBeVisible();
  });
});

test("a comment sent to an agent with no chat yet starts one", async ({
  page,
  step,
}) => {
  test.fixme(true, waitingForIntegration);
  await openApp(page, "/Roadmap");

  await step("a comment on the roadmap goes to the agent", async () => {
    await selectText(page, "Ship the editor.");
    await page.getByRole("button", { name: "Comment", exact: true }).click();
    await page
      .getByRole("textbox", { name: "Comment" })
      .fill("Add the chat to this line");
    await page.getByRole("button", { name: "Send to agent" }).click();
    await expect(page.getByText(/^Sent to/)).toBeVisible();
    await expect(page.locator(".comment-highlight")).toHaveText(
      "Ship the editor.",
    );
  });

  await step(
    "the new chat shows the comment and the agent's reply",
    async () => {
      await page.getByText(/^Sent to/).click();
      await expect(chatPanel(page).getByText("Comment")).toBeVisible();
      await expect(
        chatPanel(page).getByText("Add the chat to this line"),
      ).toBeVisible();
      await expect(
        chatPanel(page).getByRole("button", { name: "Stop" }),
      ).toHaveCount(0);
    },
  );
});

test("a long edit streams into the page with the agent's caret", async ({
  page,
  step,
}) => {
  test.fixme(true, waitingForIntegration);
  await openApp(page, "/Roadmap");
  await openChat(page);

  await step("the agent writes a Q2 section", async () => {
    await ask(page, "Add a Q2 section");
    const preview = page.locator(".agent-preview");
    await expect(preview).toContainText("is writing");
    await expect(page.locator(".remote-caret.is-agent")).toBeVisible();
    await expect(
      chatPanel(page).getByRole("region", { name: /Writing Roadmap/ }),
    ).toBeVisible();
  });

  await step("the section lands in the page and the preview goes", async () => {
    await expect(editor(page)).toContainText("Ship comments");
    await expect(editor(page)).toContainText("Ship history");
    await expect(page.locator(".agent-preview")).toHaveCount(0);
    await expect(
      chatPanel(page).getByText("Added a Q2 section."),
    ).toBeVisible();
    await expect(
      chatPanel(page).getByRole("region", { name: /Edited Roadmap/ }),
    ).toBeVisible();
  });
});

test("a turn is undone from the chat", async ({ page, step }) => {
  test.fixme(true, waitingForIntegration);
  await openApp(page, "/Roadmap");
  await openChat(page);

  await step("the agent edits the roadmap", async () => {
    await ask(page, "Mention the chat on the roadmap");
    await expect(editor(page)).toContainText("Ship the editor and the chat.");
    await expect(
      chatPanel(page).getByRole("button", { name: "Undo changes" }),
    ).toBeVisible();
  });

  await step("undo puts the old line back", async () => {
    await chatPanel(page).getByRole("button", { name: "Undo changes" }).click();
    await expect(editor(page)).toContainText("Ship the editor.");
    await expect(editor(page)).not.toContainText("and the chat");
    await expect(chatPanel(page).getByText("Changes undone.")).toBeVisible();
  });

  await step("nothing is left to undo", async () => {
    await expect(
      chatPanel(page).getByRole("button", { name: /^Undo/ }),
    ).toHaveCount(0);
    await expect(
      chatPanel(page).getByRole("region", {
        name: /Undid the change to Roadmap/,
      }),
    ).toBeVisible();
  });
});
