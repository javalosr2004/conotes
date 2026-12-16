import type { Locator, Page } from "@playwright/test";
import { editor, openApp } from "../support/app";
import { screenFor } from "../support/screens";
import { expect, test } from "../support/test";

test.use({ fixture: "agents" });

function sidePanel(page: Page): Locator {
  return page.getByRole(
    page.viewportSize()?.width === 390 ? "dialog" : "complementary",
    {
      name: "Agents and comments",
    },
  );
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

for (const width of [390, 1440]) {
  test.describe(`at ${String(width)}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize(screenFor(width));
    });

    test("starting a comment puts the cursor in it, and sending keeps focus in the panel", async ({
      page,
      step,
    }) => {
      await openApp(page, "/Roadmap");

      await step("Comment opens the panel with the field focused", async () => {
        await selectText(page, "Ship the editor.");
        await page
          .getByRole("button", { name: "Comment", exact: true })
          .click();
        await expect(
          sidePanel(page).getByRole("textbox", { name: "Comment" }),
        ).toBeFocused();
      });

      await step("after sending, focus stays on the comments tab", async () => {
        await page.keyboard.type("Add the chat to this line");
        await sidePanel(page)
          .getByRole("button", { name: "Send to agent" })
          .click();
        await expect(page.getByText("Sent to Fake agent")).toBeVisible();
        await expect(
          sidePanel(page).getByRole("tab", { name: /Comments/ }),
        ).toBeFocused();
      });
    });

    test("answering a permission returns focus to the message box", async ({
      page,
      step,
    }) => {
      await openApp(page, "/Roadmap");
      await page.getByRole("button", { name: "Chat and comments" }).click();
      await sidePanel(page).getByRole("tab", { name: "Chat" }).click();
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
