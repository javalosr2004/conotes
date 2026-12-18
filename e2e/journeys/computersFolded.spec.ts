import type { Locator, Page } from "@playwright/test";
import { computerName } from "../support/startTeam";
import { expectAccessible } from "../support/test";
import { expect, teamTest } from "../support/teamTest";
import {
  newPage,
  newTeamspace,
  pairComputer,
  setUpOwner,
  showSidebar,
} from "../support/teamSteps";

async function openComputers(page: Page): Promise<Locator> {
  await showSidebar(page);
  await page.getByRole("button", { name: "Computers" }).click();
  return page.getByRole("dialog", { name: "Computers" });
}

function cardIn(dialog: Locator, state: "Online" | "Offline"): Locator {
  return dialog
    .getByRole("region", { name: computerName })
    .filter({ hasText: state });
}

function headerOf(card: Locator): Locator {
  return card.getByRole("button", { name: computerName, exact: true });
}

async function waitForSignIn(page: Page): Promise<void> {
  await page.getByRole("treeitem", { name: "Roadmap" }).click();
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  const chat = page.getByRole("complementary", { name: "Chat" });
  await chat.getByRole("button", { name: "Fake agent", exact: true }).click();
  await page.getByRole("menuitemcheckbox", { name: /^Fake locked/ }).click();
  const composer = chat.getByRole("textbox", { name: /^Message/ });
  await composer.fill("Say hello");
  await composer.press("Enter");
  await expect(chat.getByText(/^Waiting for you to sign in/)).toBeVisible();
}

teamTest(
  "@team each computer folds from its header, starts sensibly and stays as the person left it",
  async ({ team, people }) => {
    const ana = await people.open(1440, 900);
    await teamTest.step("the owner pairs a computer", async () => {
      await setUpOwner(ana, team.setupLink);
      await newTeamspace(ana, "Studio");
      await newPage(ana, "Roadmap", "Ship the editor.");
      await pairComputer(ana, team, "Studio");
    });

    await teamTest.step("a computer on its own starts open", async () => {
      const dialog = await openComputers(ana);
      const card = cardIn(dialog, "Online");
      await expect(headerOf(card)).toHaveAttribute("aria-expanded", "true");
      await expect(card.getByText("Fake agent")).toBeVisible();
      await ana.keyboard.press("Escape");
    });

    await teamTest.step(
      "the keyboard folds it, and what needs the owner stays in sight",
      async () => {
        await waitForSignIn(ana);
        const card = cardIn(await openComputers(ana), "Online");
        const trouble = card.getByText("Fake locked needs sign-in");
        await expect(trouble).toBeHidden();
        await headerOf(card).focus();
        await ana.keyboard.press("Enter");
        await expect(headerOf(card)).toHaveAttribute("aria-expanded", "false");
        await expect(card.getByText("Fake agent")).toBeHidden();
        await expect(trouble).toBeVisible();
        await expect(card).toContainText("CoNotes/Studio");
        await expectAccessible(ana);
        await ana.keyboard.press("Space");
        await expect(headerOf(card)).toHaveAttribute("aria-expanded", "true");
        await ana.keyboard.press("Escape");
      },
    );

    await teamTest.step(
      "with two, the online one starts open and the offline one folded",
      async () => {
        const second = await pairComputer(ana, team, "Studio");
        await second.close();
        await ana.reload();
        const dialog = await openComputers(ana);
        const online = cardIn(dialog, "Online");
        const offline = cardIn(dialog, "Offline");
        await expect(headerOf(online)).toHaveAttribute("aria-expanded", "true");
        await expect(headerOf(offline)).toHaveAttribute(
          "aria-expanded",
          "false",
        );
        await expect(offline.getByText("Fake agent")).toBeHidden();
        await expect(offline).toContainText("CoNotes/Studio");
        await expectAccessible(ana);
      },
    );

    await teamTest.step(
      "Remove asks without opening a folded computer",
      async () => {
        const offline = cardIn(
          ana.getByRole("dialog", { name: "Computers" }),
          "Offline",
        );
        await offline.getByRole("button", { name: "Remove" }).click();
        await expect(headerOf(offline)).toHaveAttribute(
          "aria-expanded",
          "false",
        );
        await offline.getByRole("button", { name: "Keep it" }).click();
      },
    );

    await teamTest.step(
      "both choices are kept after a reload, also on a phone",
      async () => {
        const shown = ana.getByRole("dialog", { name: "Computers" });
        await headerOf(cardIn(shown, "Online")).click();
        await headerOf(cardIn(shown, "Offline")).click();
        await ana.setViewportSize({ width: 390, height: 844 });
        await ana.reload();
        const dialog = await openComputers(ana);
        const online = cardIn(dialog, "Online");
        await expect(headerOf(online)).toHaveAttribute(
          "aria-expanded",
          "false",
        );
        await expect(headerOf(cardIn(dialog, "Offline"))).toHaveAttribute(
          "aria-expanded",
          "true",
        );
        await expectAccessible(ana);
        const target = await headerOf(online).boundingBox();
        expect(target?.height).toBeGreaterThanOrEqual(44);
      },
    );
  },
);
