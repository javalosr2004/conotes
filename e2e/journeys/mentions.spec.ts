import type { Locator, Page } from "@playwright/test";
import { editor, openApp, selectText } from "../support/app";
import { passAlong, threadReply } from "../support/fakeAgent";
import { expect, expectAccessible, test } from "../support/test";

test.use({ fixture: "agents" });

function chatPanel(page: Page): Locator {
  return page.locator(".side-panel, .side-sheet");
}

function composer(page: Page): Locator {
  return chatPanel(page).getByRole("textbox", { name: /^Message/ });
}

function thread(page: Page): Locator {
  return page.locator(".comment-card");
}

async function commentMentioning(
  page: Page,
  agent: string,
  text: string,
): Promise<void> {
  await selectText(page, "Ship the editor.");
  await page.getByRole("button", { name: "Comment", exact: true }).click();
  const field = page.getByRole("textbox", { name: "Comment" });
  await field.pressSequentially(`@${agent.slice(0, 4)}`);
  const picker = page.getByRole("listbox", { name: "Mention" });
  await expect(picker.getByRole("option").first()).toContainText(agent);
  await field.press("Enter");
  await expect(field).toHaveValue(`@${agent} `);
  await field.pressSequentially(text);
  await field.press("ControlOrMeta+Enter");
}

test("an agent mentioned in a comment answers in the thread", async ({
  page,
  step,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/Roadmap");

  await step("the mention picker offers agents and people", async () => {
    await selectText(page, "Ship the editor.");
    await page.getByRole("button", { name: "Comment", exact: true }).click();
    const field = page.getByRole("textbox", { name: "Comment" });
    await field.pressSequentially("@");
    const picker = page.getByRole("listbox", { name: "Mention" });
    await expect(
      picker.getByRole("option", { name: /Fake agent/ }),
    ).toBeVisible();
    await expect(picker.getByRole("option", { name: /You/ })).toBeVisible();
    await expectAccessible(page);
    await field.press("Escape");
    await expect(picker).toBeHidden();
    await field.press("Escape");
  });

  await step("the comment mentions the agent and it replies", async () => {
    await commentMentioning(page, "Fake agent", "answer in the thread");
    await expect(thread(page).locator(".mention")).toHaveText("@Fake agent");
    await expect(thread(page).getByText(threadReply)).toBeVisible({
      timeout: 20_000,
    });
  });
});

test("agents hand a thread along until the computer's limit stops them", async ({
  page,
  step,
}) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await openApp(page, "/Roadmap");

  await step(
    "the owner lets agents start three turns from one request",
    async () => {
      await page.getByRole("button", { name: "Computers" }).click();
      const computers = page.getByRole("dialog", { name: "Computers" });
      const handoffs = computers.getByRole("spinbutton", {
        name: /Agent handoffs/,
      });
      await expect(handoffs).toHaveValue("10");
      await handoffs.fill("3");
      await handoffs.press("Enter");
      await expect(handoffs).toHaveValue("3");
      await expectAccessible(page);
      await computers.getByRole("button", { name: "Close" }).click();
    },
  );

  await step("a person asks one agent to pass it along", async () => {
    await commentMentioning(page, "Fake agent", passAlong);
  });

  await step(
    "the agents mention each other, then the chain stops",
    async () => {
      await expect(
        thread(page).getByText(
          /did not hand this to @Fake agent: agents already started 3 turns/,
        ),
      ).toBeVisible({ timeout: 30_000 });
      await expect(
        thread(page).locator(".comment-body", { hasText: passAlong }),
      ).toHaveCount(5);
    },
  );
});

test("a waiting question shows a dot, the tab count and the inbox", async ({
  page,
  step,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/Roadmap");
  await page.getByRole("button", { name: "Chat", exact: true }).click();

  await step("the agent asks before editing", async () => {
    await composer(page).fill("Ask before editing the roadmap");
    await composer(page).press("Enter");
    await expect(
      chatPanel(page)
        .getByRole("button", { name: /^Allow/ })
        .first(),
    ).toBeVisible();
    await expect(page).toHaveTitle("(1) CoNotes");
  });

  await step(
    "the chat list marks the chat and the bell counts it",
    async () => {
      await chatPanel(page).getByRole("button", { name: "All chats" }).click();
      const chats = chatPanel(page).getByRole("list", { name: "Chats" });
      await expect(chats.locator(".unread-dot")).toHaveCount(1);
      await page.getByRole("button", { name: "Inbox, 1 new" }).click();
      const inbox = page.getByRole("menu", { name: "Inbox, 1 new" });
      await expect(
        inbox.getByRole("menuitem", { name: /Ask before editing/ }),
      ).toBeVisible();
      await expectAccessible(page);
    },
  );

  await step(
    "opening it goes to the question and answering clears it",
    async () => {
      await page
        .getByRole("menu")
        .getByRole("menuitem", { name: /Ask before editing/ })
        .click();
      await chatPanel(page)
        .getByRole("button", { name: /^Allow/ })
        .first()
        .click();
      await expect(page).toHaveTitle("CoNotes");
      await expect(page.getByRole("button", { name: "Inbox" })).toBeVisible();
    },
  );
});

test("the composer offers the agent's commands and says when none match", async ({
  page,
  step,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page, "/Roadmap");
  await page.getByRole("button", { name: "Chat", exact: true }).click();

  await step("after a first reply the agent's commands are known", async () => {
    await composer(page).fill("Say hello");
    await composer(page).press("Enter");
    await expect(
      chatPanel(page).getByText("Here is a streamed reply."),
    ).toBeVisible();
  });

  await step("a slash lists the commands and Enter picks one", async () => {
    await composer(page).pressSequentially("/");
    const commands = page.getByRole("listbox", { name: "Commands" });
    await expect(commands.getByRole("option")).toHaveCount(2);
    await expect(
      commands.getByRole("option", { name: /\/review/ }),
    ).toContainText("Review the open page");
    await composer(page).pressSequentially("sum");
    await composer(page).press("Enter");
    await expect(composer(page)).toHaveValue("/summarize ");
    await expect(commands).toBeHidden();
  });

  await step(
    "a command that does not exist says so and still sends",
    async () => {
      await composer(page).fill("");
      await composer(page).pressSequentially("/unknown");
      await expect(
        page.getByRole("listbox", { name: "Commands" }).getByRole("option"),
      ).toHaveText(["No matching command"]);
      await expectAccessible(page);
      await composer(page).press("Enter");
      await expect(
        chatPanel(page).locator(".you-text", { hasText: "/unknown" }),
      ).toBeVisible();
    },
  );

  await step("an at sign adds a page as context", async () => {
    await composer(page).pressSequentially("@Welc");
    const picker = page.getByRole("listbox", {
      name: "Mention a page or agent",
    });
    await picker.getByRole("option", { name: /Welcome/ }).click();
    await expect(chatPanel(page).locator(".composer-context")).toContainText(
      "Welcome",
    );
    await expect(composer(page)).toHaveValue("");
  });
});

test("a page mention of an agent starts it on the page", async ({
  page,
  step,
}) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await openApp(page, "/Roadmap");

  await step("typing an at sign in the page opens the picker", async () => {
    await editor(page).click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("@Fake");
    const picker = page.getByRole("listbox", { name: "Mention" });
    await expect(
      picker.getByRole("option", { name: /Fake agent/ }),
    ).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(
      editor(page).locator('a[href^="mention:agent/agent#"]'),
    ).toHaveText("@Fake agent");
  });

  await step(
    "the agent's conversation opens in a thread on the mention",
    async () => {
      await page.keyboard.type("say hello");
      await page
        .getByRole("button", { name: /^Comment on .@Fake agent/ })
        .click();
      const openAsChat = page.getByRole("button", { name: /^Open as chat/ });
      await expect(openAsChat).toBeVisible();
      await expect(
        thread(page).locator(".comment-body", { hasText: "@Fake agent" }),
      ).toBeVisible();
      await expectAccessible(page);
      await openAsChat.click();
      await expect(
        chatPanel(page).getByText("Here is a streamed reply."),
      ).toBeVisible();
    },
  );

  await step("the chat list leaves thread chats out", async () => {
    await chatPanel(page).getByRole("button", { name: "All chats" }).click();
    await expect(chatPanel(page).getByText("No chats yet.")).toBeVisible();
  });
});
