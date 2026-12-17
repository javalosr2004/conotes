import type { Locator, Page } from "@playwright/test";
import { lockedCode, lockedKey } from "./fakeAgent";

function panel(page: Page): Locator {
  return page.locator(".side-panel, .side-sheet");
}

function signIn(page: Page): Locator {
  return page.getByRole("region", { name: "Sign in to Fake locked" });
}

async function holdBack(page: Page, step: string): Promise<void> {
  await page.routeWebSocket(/\/socket$/, (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((message) => {
      server.send(message);
    });
    server.onMessage((message) => {
      if (typeof message === "string" && message.includes(step)) return;
      socket.send(message);
    });
  });
  await page.reload();
  await page.locator(".conotes-prose").first().waitFor();
}

async function waiting(page: Page): Promise<void> {
  const toggle = page.getByRole("button", { name: "Chat", exact: true });
  if ((await toggle.getAttribute("aria-expanded")) !== "true") {
    await toggle.click();
  }
  await panel(page)
    .getByRole("button", { name: "Fake agent", exact: true })
    .click();
  await page.getByRole("menuitemcheckbox", { name: "Fake locked" }).click();
  const composer = panel(page).getByRole("textbox", { name: /^Message/ });
  await composer.fill("Say hello");
  await composer.press("Enter");
  await panel(page)
    .getByText(/Waiting for you to sign in/)
    .waitFor();
}

async function needed(page: Page): Promise<void> {
  await waiting(page);
  await panel(page).getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("dialog", { name: "Computers" }).waitFor();
}

async function methods(page: Page): Promise<void> {
  await needed(page);
  await page
    .getByRole("dialog", { name: "Computers" })
    .getByRole("listitem")
    .filter({ hasText: "Fake locked" })
    .getByRole("button", { name: "Sign in" })
    .click();
  await signIn(page)
    .getByRole("button", { name: /API key/ })
    .waitFor();
}

async function choose(
  page: Page,
  method: RegExp,
  field: string,
): Promise<void> {
  await methods(page);
  await signIn(page).getByRole("button", { name: method }).click();
  await signIn(page).getByLabel(field).waitFor();
}

async function enterKey(page: Page, key: string): Promise<void> {
  await choose(page, /API key/, "API key");
  await signIn(page).getByLabel("API key").fill(key);
  await signIn(page).getByRole("button", { name: "Sign in" }).click();
}

export const signInStates: Record<string, (page: Page) => Promise<void>> = {
  "sign-in-waiting": waiting,
  "sign-in-needed": needed,
  "sign-in-methods": methods,
  "sign-in-working": async (page) => {
    await holdBack(page, '"kind":"enter"');
    await methods(page);
    await signIn(page)
      .getByRole("button", { name: /API key/ })
      .click();
    await signIn(page)
      .getByText(/^Waiting for Fake locked/)
      .waitFor();
  },
  "sign-in-open": async (page) => {
    await holdBack(page, '"kind":"enter"');
    await methods(page);
    await signIn(page)
      .getByRole("button", { name: /browser/ })
      .click();
    await signIn(page)
      .getByRole("link", { name: "Open sign-in page" })
      .waitFor();
  },
  "sign-in-key": async (page) => {
    await choose(page, /API key/, "API key");
    await signIn(page).getByLabel("API key").fill("sk-typed");
  },
  "sign-in-code": async (page) => {
    await choose(page, /browser/, "Code");
    await signIn(page).getByLabel("Code").fill(lockedCode);
  },
  "sign-in-failed": async (page) => {
    await enterKey(page, "sk-wrong");
    await signIn(page).getByText("That API key was not accepted").waitFor();
  },
  "sign-in-done": async (page) => {
    await enterKey(page, lockedKey);
    await signIn(page)
      .getByText(/^Signed in/)
      .waitFor();
  },
};
