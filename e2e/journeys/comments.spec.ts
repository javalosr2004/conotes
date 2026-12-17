import type { Locator, Page } from "@playwright/test";
import { editor, openApp, selectText } from "../support/app";
import { screenFor } from "../support/screens";
import { expect, expectAccessible, test } from "../support/test";

const mod = process.platform === "darwin" ? "Meta" : "Control";

function bubbleComment(page: Page): Locator {
  return page
    .getByRole("toolbar", { name: "Selection" })
    .getByRole("button", { name: "Comment", exact: true });
}

function card(page: Page): Locator {
  return page.locator(".comment-card");
}

async function comment(page: Page, text: string, body: string): Promise<void> {
  await selectText(page, text);
  await bubbleComment(page).click();
  await expect(page.getByRole("toolbar", { name: "Selection" })).toHaveCount(0);
  await card(page).getByRole("textbox", { name: "Comment" }).fill(body);
  await card(page)
    .getByRole("button", { name: "Comment", exact: true })
    .click();
  await expect(card(page).getByText(body)).toBeVisible();
  await expect(card(page).getByText("Sending…")).toHaveCount(0);
}

async function selectionText(page: Page): Promise<string> {
  return page.evaluate(() => window.getSelection()?.toString() ?? "");
}

test.describe("with the agents fixture", () => {
  test.use({ fixture: "agents" });

  for (const width of [390, 1440]) {
    test(`comments open on their text and step through the page at ${String(width)}`, async ({
      page,
      step,
    }) => {
      await page.setViewportSize(screenFor(width));
      await openApp(page, "/Roadmap");

      await step("two comments are made right where the text is", async () => {
        await comment(page, "Ship the editor.", "Should this include tables?");
        await page.keyboard.press("Escape");
        await expect(card(page)).toHaveCount(0);
        await comment(page, "Q1", "Rename to First quarter");
        await page.keyboard.press("Escape");
        await expect(page.locator(".comment-highlight")).toHaveCount(2);
        await expect(
          page.getByRole("complementary", { name: "Chat" }),
        ).toHaveCount(0);
      });

      await step("the count steps through them in page order", async () => {
        const count = page.getByRole("button", { name: /2 open comments/ });
        await count.click();
        await expect(card(page)).toBeFocused();
        await expect(card(page)).toContainText("Rename to First quarter");
        await expect(card(page)).toContainText("1 of 2");
        await card(page).getByRole("button", { name: "Next comment" }).click();
        await expect(card(page)).toContainText("Should this include tables?");
        await expect(page.locator(".comment-highlight.is-active")).toHaveText(
          "Ship the editor.",
        );
        await expectAccessible(page);
      });

      await step("a reply lands and resolving closes the card", async () => {
        const reply = card(page).getByRole("textbox", { name: "Reply" });
        await reply.fill("Tables come later");
        await card(page)
          .getByRole("button", { name: "Comment", exact: true })
          .click();
        await expect(card(page).getByText("Tables come later")).toBeVisible();
        await card(page).getByRole("button", { name: "Resolve" }).click();
        await expect(card(page)).toHaveCount(0);
        await expect(page.locator(".comment-highlight")).toHaveCount(1);
        await expect(
          page.getByRole("button", { name: /1 open comment\./ }),
        ).toBeVisible();
      });

      await step("clicking highlighted text opens its thread", async () => {
        await page.locator(".comment-highlight").click();
        await expect(card(page)).toContainText("Rename to First quarter");
        await card(page).getByRole("button", { name: "Close comment" }).click();
        await expect(card(page)).toHaveCount(0);
      });
    });
  }

  test("a whole block takes a comment and keeps it through edits and a reload", async ({
    page,
    step,
  }) => {
    await page.setViewportSize(screenFor(1440));
    await openApp(page, "/Roadmap");

    await step("a chosen block shows only the comment action", async () => {
      await editor(page).getByText("Ship the editor.").click();
      await page.keyboard.press("Escape");
      await expect(editor(page).locator(".block-selected")).toHaveCount(1);
      const bubble = page.getByRole("toolbar", { name: "Selection" });
      await expect(bubble.getByRole("button")).toHaveCount(1);
      await bubbleComment(page).click();
      await card(page)
        .getByRole("textbox", { name: "Comment" })
        .fill("This line needs a date");
      await card(page)
        .getByRole("button", { name: "Comment", exact: true })
        .click();
      await expect(page.locator(".comment-highlight")).toHaveText(
        "Ship the editor.",
      );
    });

    await step("an edit above keeps the comment on its block", async () => {
      await page.keyboard.press("Escape");
      await editor(page).getByText("Q1").click();
      await page.keyboard.press("End");
      await page.keyboard.type(" plan");
      await expect(page.locator(".comment-highlight")).toHaveText(
        "Ship the editor.",
      );
    });

    await step("after a reload the comment finds its block again", async () => {
      await openApp(page, "/Roadmap");
      await expect(editor(page)).toContainText("Q1 plan");
      await expect(page.locator(".comment-highlight")).toHaveText(
        "Ship the editor.",
      );
    });
  });

  test("Cmd+A selects the block first and the whole page next", async ({
    page,
  }) => {
    await page.setViewportSize(screenFor(1440));
    await openApp(page, "/Roadmap");
    await editor(page).getByText("Ship the editor.").click();
    await page.keyboard.press(`${mod}+a`);
    expect(await selectionText(page)).toBe("Ship the editor.");
    await page.keyboard.press(`${mod}+a`);
    const whole = await selectionText(page);
    expect(whole).toContain("Q1");
    expect(whole).toContain("Ship the editor.");
  });
});

test.describe("with the embeds fixture", () => {
  test.use({ fixture: "embeds" });

  test("an artifact block takes a comment as a whole", async ({ page }) => {
    await page.setViewportSize(screenFor(1440));
    await openApp(page, "/Sketches");
    const artifact = editor(page).locator(".artifact").first();
    await artifact.locator("figcaption").click();
    await bubbleComment(page).click();
    await card(page)
      .getByRole("textbox", { name: "Comment" })
      .fill("Use last month too");
    await card(page)
      .getByRole("button", { name: "Comment", exact: true })
      .click();
    await expect(
      editor(page).locator(".artifact.comment-highlight"),
    ).toHaveCount(1);
    await expect(
      page.getByRole("dialog", { name: "Comment on an embedded block" }),
    ).toBeVisible();
  });
});
