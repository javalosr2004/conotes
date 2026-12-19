import type { Locator, Page } from "@playwright/test";
import { editor, openApp, selectText } from "../support/app";
import { liveLine } from "../support/fakeAgent";
import { expect, expectAccessible, test } from "../support/test";

test.use({ fixture: "agents" });

function chatPanel(page: Page): Locator {
  return page.getByRole("complementary", { name: "Chat" });
}

function composer(page: Page): Locator {
  return chatPanel(page).getByRole("textbox", { name: /^Message/ });
}

async function openChat(page: Page): Promise<void> {
  const toggle = page.getByRole("button", { name: "Chat", exact: true });
  if ((await toggle.getAttribute("aria-expanded")) !== "true") {
    await toggle.click();
  }
  await expect(composer(page)).toBeVisible();
}

async function ask(page: Page, text: string): Promise<void> {
  await composer(page).fill(text);
  await composer(page).press("Enter");
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
});

test("two chats run at once and each keeps its own reply", async ({
  page,
  step,
}) => {
  await openApp(page, "/Roadmap");
  await openChat(page);

  await step("the first chat starts a slow turn", async () => {
    await ask(page, "Think about the roadmap for a while");
    await expect(
      chatPanel(page).getByText("Fake agent is working"),
    ).toBeVisible();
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
    await chatPanel(page).getByRole("button", { name: "Stop" }).click();
    await expect(
      chatPanel(page).getByText("Stopped.", { exact: true }),
    ).toBeVisible();
    await expect(
      chatPanel(page).getByRole("button", { name: "Stop" }),
    ).toHaveCount(0);
  });
});

test("a comment sent to an agent with no chat yet starts one", async ({
  page,
  step,
}) => {
  await openApp(page, "/Roadmap");

  await step("a comment on the roadmap goes to the agent", async () => {
    await selectText(page, "Ship the editor.");
    await page.getByRole("button", { name: "Comment", exact: true }).click();
    await page
      .getByRole("textbox", { name: "Comment" })
      .fill("@Fake agent Add the chat to this line");
    await page
      .locator(".comment-card")
      .getByRole("button", { name: "Comment", exact: true })
      .click();
    await expect(page.locator(".comment .mention")).toHaveText("@Fake agent");
    await expect(page.locator(".comment-highlight")).toHaveText(
      "Ship the editor.",
    );
  });

  await step(
    "the new chat shows the comment and the agent's reply",
    async () => {
      await page.getByRole("button", { name: "Open as chat" }).click();
      await expect(chatPanel(page).getByText(/^Comment · from/)).toBeVisible();
      await expect(
        chatPanel(page).getByRole("heading", {
          name: "@Fake agent Add the chat to this line",
        }),
      ).toBeVisible();
      await expect(
        chatPanel(page).locator(".you-text", {
          hasText: "Add the chat to this line",
        }),
      ).toBeVisible();
      await expect(
        chatPanel(page).getByText("Here is a streamed reply."),
      ).toBeVisible();
      await expect(
        chatPanel(page).getByRole("button", { name: "Stop" }),
      ).toHaveCount(0);
    },
  );
});

test("an agent's live edit streams into the page behind its caret", async ({
  page,
  step,
}) => {
  await openApp(page, "/Roadmap");
  await openChat(page);

  await step(
    "the agent's caret marks the line it is about to edit",
    async () => {
      await ask(page, "Rewrite the Q1 line");
      const caret = page.locator(".remote-caret.is-agent");
      await expect(caret).toBeVisible();
      await expect(caret).toContainText("Fake agent");
      await expect(
        chatPanel(page).getByRole("region", { name: "Editing Roadmap" }),
      ).toBeVisible();
    },
  );

  await step("the new words are revealed with the caret leading", async () => {
    await page.locator(".reveal-caret").waitFor();
    await expect(page.locator(".reveal-pending").first()).toBeAttached();
    await expect(editor(page)).toContainText(liveLine);
    await expect(page.locator(".reveal-pending")).toHaveCount(0);
  });

  await step("the caret leaves when the turn ends", async () => {
    await expect(
      chatPanel(page).getByText("Rewrote the Q1 line."),
    ).toBeVisible();
    await expect(page.locator(".remote-caret.is-agent")).toHaveCount(0);
    await expect(
      chatPanel(page).getByRole("region", { name: "Edited Roadmap" }),
    ).toBeVisible();
    await expectAccessible(page);
  });
});

test("a long edit streams into the page with the agent's caret", async ({
  page,
  step,
}) => {
  await openApp(page, "/Roadmap");
  await openChat(page);

  await step("the agent writes a Q2 section", async () => {
    await ask(page, "Add a Q2 section");
    await expect(
      page.getByRole("group", { name: /Fake agent is writing/ }),
    ).toContainText("Ship comments");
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

test("an agent's own Write streams into the page with its caret and lands", async ({
  page,
  step,
}) => {
  await openApp(page, "/Roadmap");
  await openChat(page);
  await chatPanel(page)
    .getByRole("button", { name: "Fake agent", exact: true })
    .click();
  await page.getByRole("menuitemcheckbox", { name: "Fake claude" }).click();

  await step("the agent's Write streams into the page", async () => {
    await ask(page, "Write the Q2 plan");
    const preview = page.getByRole("group", { name: /Fake claude is writing/ });
    await expect(preview).toContainText("Comments reach agents");
    await expect(preview).not.toContainText("for each turn");
    await expect(page.locator(".remote-caret.is-agent")).toBeVisible();
    await expect(page.locator(".remote-caret.is-agent")).toContainText(
      "Fake claude",
    );
  });

  await step("the written page lands and the preview goes", async () => {
    await expect(
      chatPanel(page)
        .getByRole("paragraph")
        .filter({ hasText: "Wrote the Q2 plan." }),
    ).toBeVisible();
    await expect(page.locator(".agent-preview")).toHaveCount(0);
    await expect(editor(page)).toContainText("\u201cUndo\u201d for each turn.");
    await expect(editor(page)).toContainText("Ship the editor.");
    await expect(
      chatPanel(page).getByRole("region", { name: /Edited Roadmap/ }),
    ).toBeVisible();
    await expect(chatPanel(page)).not.toContainText("Comments reach agents");
    await expectAccessible(page);
  });
});

test("a long edit with nothing written says so and leaves the page alone", async ({
  page,
  step,
}) => {
  await openApp(page, "/Roadmap");
  await openChat(page);

  await step("the agent only thinks the section", async () => {
    await ask(page, "Only think about Q2");
    await expect(
      chatPanel(page).getByText("I could not write the Q2 section."),
    ).toBeVisible();
  });

  await step("the chat says nothing was written", async () => {
    await expect(
      chatPanel(page).getByRole("region", {
        name: "Nothing written to Roadmap",
      }),
    ).toBeVisible();
    await expect(
      chatPanel(page).getByRole("region", { name: /Edited Roadmap/ }),
    ).toHaveCount(0);
    await expect(
      chatPanel(page).getByRole("button", { name: /^Undo/ }),
    ).toHaveCount(0);
    await expect(editor(page)).toContainText("Ship the editor.");
    await expect(editor(page)).not.toContainText("Q2");
  });
});

test("a turn is undone from the chat", async ({ page, step }) => {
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
        name: /Undid edit to Roadmap/,
      }),
    ).toBeVisible();
  });
});

test("a reply never loads a picture from elsewhere", async ({ page, step }) => {
  const outside: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).port === "9") outside.push(request.url());
  });
  await openApp(page, "/Roadmap");
  await openChat(page);

  await step(
    "a reply with pictures shows the outside one as a link",
    async () => {
      await ask(page, "Show a picture");
      const reply = chatPanel(page).locator(".reply");
      await expect(
        reply.getByRole("link", { name: "a tracker" }),
      ).toHaveAttribute("href", "http://127.0.0.1:9/pixel.png");
      await expect(
        reply.getByRole("img", { name: "the plan" }),
      ).toHaveAttribute(
        "src",
        /^\/files\/[0-9a-f-]+\/[\w-]{43}\/assets\/plan\.svg$/,
      );
    },
  );

  await step("nothing was fetched from outside", async () => {
    await page.waitForTimeout(300);
    expect(outside).toEqual([]);
  });
});

test("an agent's model and effort are picked beside it, and each agent comes back with its last picks", async ({
  page,
  step,
}) => {
  await openApp(page, "/Roadmap");
  await openChat(page);
  const panel = chatPanel(page);
  const model = panel.getByRole("button", { name: /^Model: / });
  const effort = panel.getByRole("button", { name: /^Effort: / });
  const switchTo = async (from: string, to: string): Promise<void> => {
    await panel.getByRole("button", { name: from, exact: true }).click();
    await page.getByRole("menuitemcheckbox", { name: to }).click();
  };

  await step("an agent without models shows none", async () => {
    await expect(model).toHaveCount(0);
    await expect(effort).toHaveCount(0);
  });

  await step(
    "another agent shows its models and efforts before its first turn",
    async () => {
      await switchTo("Fake agent", "Fake claude");
      await expect(model).toHaveText("Opus");
      await expect(effort).toHaveText("Low");
      await model.click();
      await page.getByRole("menuitemcheckbox", { name: "Sonnet" }).click();
      await effort.click();
      await page.getByRole("menuitemcheckbox", { name: "High" }).click();
      await expect(model).toHaveText("Sonnet");
      await expect(effort).toHaveText("High");
      await expectAccessible(page);
    },
  );

  await step("the turn runs with the model and effort picked", async () => {
    await ask(page, "Which model are you");
    await expect(
      panel.getByText("Model: sonnet · effort: high", { exact: true }),
    ).toBeVisible();
  });

  await step(
    "switching away and back, even after a reload, brings the picks back",
    async () => {
      await switchTo("Fake claude", "Fake agent");
      await expect(model).toHaveCount(0);
      await switchTo("Fake agent", "Fake claude");
      await expect(model).toHaveText("Sonnet");
      await expect(effort).toHaveText("High");
      await page.reload();
      await openChat(page);
      await panel.getByRole("button", { name: "New chat" }).click();
      await switchTo("Fake claude", "Fake agent");
      await switchTo("Fake agent", "Fake claude");
      await expect(model).toHaveText("Sonnet");
      await expect(effort).toHaveText("High");
    },
  );
});
