import type { Locator, Page } from "@playwright/test";
import { openApp } from "../support/app";
import { lockedCode } from "../support/fakeAgent";
import { expect, expectAccessible, test } from "../support/test";

test.use({ fixture: "agents" });

function chatPanel(page: Page): Locator {
  return page.getByRole("complementary", { name: "Chat" });
}

function lockedRow(page: Page): Locator {
  return page
    .getByRole("dialog", { name: "Computers" })
    .getByRole("listitem")
    .filter({ hasText: "Fake locked" });
}

function signInPanel(page: Page): Locator {
  return page.getByRole("region", { name: "Sign in to Fake locked" });
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
});

test("a turn waits for sign-in on this computer, the person signs in from the web, and the turn runs", async ({
  page,
  socket,
  step,
}) => {
  await openApp(page, "/Roadmap");
  await page.getByRole("button", { name: "Chat", exact: true }).click();

  await step("the turn says it is waiting for a sign-in", async () => {
    await chatPanel(page)
      .getByRole("button", { name: "Fake agent", exact: true })
      .click();
    await page.getByRole("menuitemcheckbox", { name: "Fake locked" }).click();
    const composer = chatPanel(page).getByRole("textbox", {
      name: /^Message/,
    });
    await composer.fill("Say hello");
    await composer.press("Enter");
    await expect(
      chatPanel(page).getByText(
        "Waiting for you to sign in to Fake locked on this computer",
      ),
    ).toBeVisible();
  });

  await step("Sign in opens the computer's ways to sign in", async () => {
    await chatPanel(page).getByRole("button", { name: "Sign in" }).click();
    await expect(lockedRow(page)).toContainText("Needs sign-in");
    await lockedRow(page).getByRole("button", { name: "Sign in" }).click();
    await expect(signInPanel(page)).toContainText("On this computer.");
    await expect(
      signInPanel(page).getByRole("button", { name: /Use an API key/ }),
    ).toBeVisible();
    await expect(
      signInPanel(page).getByRole("button", { name: /terminal/ }),
    ).toHaveCount(0);
    await expectAccessible(page);
  });

  await step(
    "cancel closes the sign-in and leaves the agent waiting",
    async () => {
      await signInPanel(page).getByRole("button", { name: "Cancel" }).click();
      await expect(signInPanel(page)).toHaveCount(0);
      await expect(lockedRow(page)).toContainText("Needs sign-in");
    },
  );

  await step(
    "the browser sign-in links to its page and asks for the code",
    async () => {
      await lockedRow(page).getByRole("button", { name: "Sign in" }).click();
      await signInPanel(page)
        .getByRole("button", { name: /Sign in with a browser/ })
        .click();
      await expect(
        signInPanel(page).getByRole("link", {
          name: "Open the sign-in page again",
        }),
      ).toHaveAttribute("href", /^https:\/\/sign-in\.example\/device/);
      await expect(signInPanel(page)).toContainText(
        "Encrypted in this browser for this computer",
      );
      const code = signInPanel(page).getByLabel("Code");
      const masking = (): Promise<string> =>
        code.evaluate((input) =>
          getComputedStyle(input).getPropertyValue("-webkit-text-security"),
        );
      await expect(code).toHaveAttribute("type", "text");
      await expect.poll(masking).toBe("disc");
      const show = signInPanel(page).getByRole("button", { name: "Show" });
      await show.click();
      await expect(show).toHaveAttribute("aria-pressed", "true");
      await expect.poll(masking).toBe("none");
      await show.click();
      await expect.poll(masking).toBe("disc");
      await expectAccessible(page);
    },
  );

  await step("a wrong code fails and says so", async () => {
    await signInPanel(page).getByLabel("Code").fill("NOPE-NOPE");
    await signInPanel(page).getByRole("button", { name: "Sign in" }).click();
    await expect(signInPanel(page)).toContainText("That code was not accepted");
  });

  await step(
    "trying again with the right code signs the agent in",
    async () => {
      await signInPanel(page)
        .getByRole("button", { name: "Try again" })
        .click();
      await signInPanel(page).getByLabel("Code").fill(lockedCode);
      await signInPanel(page).getByRole("button", { name: "Sign in" }).click();
      await expect(signInPanel(page)).toContainText(
        "Signed in. Fake locked is ready on this computer.",
      );
      await expect(lockedRow(page)).toContainText("Signed in");
    },
  );

  await step("the waiting turn runs", async () => {
    await signInPanel(page).getByRole("button", { name: "Done" }).click();
    await page.keyboard.press("Escape");
    await expect(
      chatPanel(page).getByText("Here is a streamed reply."),
    ).toBeVisible();
  });

  const secrets = socket
    .sent()
    .filter((message) => message.type === "agent.signInSecret");
  expect(secrets).toHaveLength(2);
  expect(JSON.stringify(socket.sent())).not.toContain(lockedCode);
});
