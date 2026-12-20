import type { Locator, Page } from "@playwright/test";
import { openApp, selectText } from "../support/app";
import { screenFor } from "../support/screens";
import { expect, test } from "../support/test";

test.use({ fixture: "agents" });

function sidePanel(page: Page): Locator {
  return page.getByRole(
    page.viewportSize()?.width === 390 ? "dialog" : "complementary",
    {
      name: "Chat",
    },
  );
}

for (const width of [390, 1440]) {
  test.describe(`at ${String(width)}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize(screenFor(width));
    });

    test("starting a comment puts the cursor in it beside the text, and sending keeps focus on its card", async ({
      page,
      step,
    }) => {
      await openApp(page, "/Roadmap");

      await step("Comment opens a card with the field focused", async () => {
        await selectText(page, "Ship the editor.");
        await page
          .getByRole("button", { name: "Comment", exact: true })
          .click();
        await expect(
          page
            .getByRole("dialog", { name: "New comment" })
            .getByRole("textbox", { name: "Comment" }),
        ).toBeFocused();
        await expect(page.locator(".comment-highlight.is-draft")).toHaveText(
          "Ship the editor.",
        );
      });

      await step(
        "after sending, focus stays on the comment's card",
        async () => {
          await page.keyboard.type("@Fake agent Add the chat to this line");
          await page
            .locator(".comment-card")
            .getByRole("button", { name: "Comment", exact: true })
            .click();
          await expect(
            page.getByRole("dialog", { name: /^Comment on/ }),
          ).toBeFocused();
          await expect(sidePanel(page)).toHaveCount(0);
        },
      );
    });

    test("answering a permission returns focus to the message box", async ({
      page,
      step,
    }) => {
      await openApp(page, "/Roadmap");
      await page.getByRole("button", { name: "Chat", exact: true }).click();
      const composer = sidePanel(page).getByRole("textbox", {
        name: /^Message/,
      });

      await step("the agent asks before editing", async () => {
        await composer.fill("Ask before editing the roadmap");
        await composer.press("Enter");
        await expect(
          sidePanel(page)
            .getByRole("button", { name: /^Allow/ })
            .first(),
        ).toBeVisible();
      });

      await step(
        "the answer is given and focus is back in the box",
        async () => {
          await sidePanel(page)
            .getByRole("button", { name: /^Allow/ })
            .first()
            .click();
          await expect(composer).toBeFocused();
        },
      );
    });
  });
}
