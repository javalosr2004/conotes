import type { Locator, Page } from "@playwright/test";
import { openApp, selectText } from "../support/app";
import { explainInThread } from "../support/fakeAgent";
import { expect, expectAccessible, test } from "../support/test";
import { screenFor } from "../support/screens";

test.use({ fixture: "agents" });

function card(page: Page): Locator {
  return page.locator(".comment-card");
}

async function askAgent(page: Page, text: string): Promise<void> {
  await selectText(page, "Ship the editor.");
  await page.getByRole("button", { name: "Comment", exact: true }).click();
  const field = page.getByRole("textbox", { name: "Comment" });
  await field.pressSequentially("@Fake");
  await expect(
    page.getByRole("listbox", { name: "Mention" }).getByRole("option").first(),
  ).toContainText("Fake agent");
  await field.press("Enter");
  await field.pressSequentially(text);
  await field.press("ControlOrMeta+Enter");
}

for (const width of [390, 1440]) {
  test(`an answer streams into its thread and a reply goes on at ${String(width)}`, async ({
    page,
    step,
  }) => {
    await page.setViewportSize(screenFor(width));
    await openApp(page, "/Roadmap");
    const live = card(page).locator('[data-live="true"]');

    await step("the answer is formatted while it arrives", async () => {
      await askAgent(page, explainInThread);
      await expect(live.locator("strong")).toHaveText("Q1 plan", {
        timeout: 20_000,
      });
      await expect(live.getByRole("listitem")).toHaveCount(2);
    });

    await step("it stays as one comment with its drawing", async () => {
      await expect(live).toHaveCount(0, { timeout: 20_000 });
      const answer = card(page).locator(".comment").nth(1);
      await expect(answer.locator(".comment-author")).toHaveText("Fake agent");
      await expect(answer.locator("svg rect")).toHaveCount(2);
      await expect(card(page).locator(".comment")).toHaveCount(2);
      await expect(page.locator(".notice")).toHaveCount(0);
      await expectAccessible(page);
    });

    const field = card(page).getByRole("textbox", { name: "Reply" });
    const post = card(page).getByRole("button", {
      name: "Comment",
      exact: true,
    });

    await step("the reply starts with the agent's name", async () => {
      await expect(field).toHaveValue("@Fake agent ");
      await expect(post).toBeHidden();
      await field.focus();
      await expect(page.getByRole("listbox", { name: "Mention" })).toHaveCount(
        0,
      );
      await field.pressSequentially("say that again");
      await post.click();
      await expect(live).toBeVisible({ timeout: 20_000 });
      await expect(live).toHaveCount(0, { timeout: 20_000 });
      await expect(card(page).locator(".comment")).toHaveCount(4);
    });

    await step("without the name the reply is only a comment", async () => {
      await expect(field).toHaveValue("@Fake agent ");
      await field.fill("Good, that is all.\nThanks.");
      await post.click();
      await expect(card(page).locator(".comment")).toHaveCount(5);
      await expect(field).toHaveValue("");
      await page.waitForTimeout(500);
      await expect(live).toHaveCount(0);
      await expect(card(page).locator(".comment")).toHaveCount(5);
    });
  });
}

test("an answer that arrives after the thread is closed says where it is", async ({
  page,
  step,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/Roadmap");

  await step("the thread is closed while the agent writes", async () => {
    await askAgent(page, explainInThread);
    await expect(card(page).locator('[data-live="true"]')).toBeVisible();
    await card(page).getByRole("button", { name: "Close comment" }).click();
    await expect(card(page)).toHaveCount(0);
  });

  await step("a notice leads back to the answer", async () => {
    const notice = page.locator(".notice");
    await expect(notice).toContainText("Fake agent finished on Roadmap", {
      timeout: 20_000,
    });
    await expectAccessible(page);
    await notice.getByRole("button", { name: "Open thread" }).click();
    await expect(notice).toHaveCount(0);
    await expect(card(page).locator(".comment").nth(1)).toContainText(
      "has one part",
    );
  });

  await step("reading it there clears the chat's dot", async () => {
    await page.getByRole("button", { name: "Chat", exact: true }).click();
    await page.getByRole("button", { name: "All chats" }).click();
    const chats = page.getByRole("list", { name: "Chats" });
    await expect(chats).toContainText("Mention on Roadmap");
    await expect(chats.locator(".unread-dot")).toHaveCount(0);
    await page
      .getByRole("button", { name: /^Comment on .Ship the editor/ })
      .click();
  });

  await step("a link in the answer opens its page", async () => {
    await card(page).getByRole("link", { name: "the welcome page" }).click();
    await expect(page).toHaveURL(/\/Welcome$/);
  });
});

test("a comment to the current chat goes on in it, and so does the reply", async ({
  page,
  step,
}) => {
  await page.setViewportSize(screenFor(1440));
  await openApp(page, "/Roadmap");
  const panel = page.locator(".side-panel");
  const live = card(page).locator('[data-live="true"]');
  const asked = panel.locator(".you-text");

  await step("a chat is open beside the page", async () => {
    await page.getByRole("button", { name: "Chat", exact: true }).click();
    const composer = panel.getByRole("textbox", { name: /^Message/ });
    await composer.fill("Say hello");
    await composer.press("Enter");
    await expect(panel.getByText("Here is a streamed reply.")).toBeVisible();
  });

  await step("the comment names the chat it will go to", async () => {
    await selectText(page, "Ship the editor.");
    await page.getByRole("button", { name: "Comment", exact: true }).click();
    const field = page.getByRole("textbox", { name: "Comment" });
    await field.pressSequentially("@cur");
    const option = page
      .getByRole("listbox", { name: "Mention" })
      .getByRole("option");
    await expect(option).toHaveCount(1);
    await expect(option).toContainText("Current chat");
    await expect(option).toContainText("Fake agent · continues Say hello");
    await field.press("Enter");
    await field.pressSequentially(explainInThread);
    await field.press("ControlOrMeta+Enter");
  });

  await step("that chat takes it and the thread shows the answer", async () => {
    await expect(asked).toHaveCount(2);
    await expect(card(page).locator(".comment").first()).toContainText(
      `@Fake agent ${explainInThread}`,
    );
    await expect(card(page).locator(".comment").nth(1)).toContainText(
      "has one part",
      { timeout: 20_000 },
    );
    await expect(live).toHaveCount(0, { timeout: 20_000 });
  });

  await step("a reply goes on in the same chat", async () => {
    const field = card(page).getByRole("textbox", { name: "Reply" });
    await expect(field).toHaveValue("@Fake agent ");
    await field.focus();
    await field.press("End");
    await field.pressSequentially("say that again");
    await field.press("ControlOrMeta+Enter");
    await expect(asked).toHaveCount(3);
    await expect(card(page).locator(".comment")).toHaveCount(4, {
      timeout: 20_000,
    });
    await panel.getByRole("button", { name: "All chats" }).click();
    await expect(
      panel.getByRole("list", { name: "Chats" }).getByRole("listitem"),
    ).toHaveCount(1);
  });
});
