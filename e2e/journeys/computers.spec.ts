import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { editor, pageTitle } from "../support/app";
import { liveLine } from "../support/fakeAgent";
import { computerName } from "../support/startTeam";
import { expectAccessible } from "../support/test";
import { expect, teamTest } from "../support/teamTest";
import {
  createInvitation,
  fillAccount,
  newPage,
  newTeamspace,
  openShare,
  pairComputer,
  setUpOwner,
  showSidebar,
  switcher,
} from "../support/teamSteps";

const ben = {
  name: "Ben Ito",
  email: "ben@example.com",
  password: "another long one",
};

function chatPanel(page: Page): Locator {
  return page.getByRole("complementary", { name: "Agents and comments" });
}

async function ask(page: Page, text: string): Promise<void> {
  const composer = chatPanel(page).getByRole("textbox", { name: /^Message/ });
  await composer.fill(text);
  await composer.press("Enter");
}

teamTest(
  "@team an owner pairs a computer from the web, its agent edits live for a teammate, and undo works",
  async ({ team, people }) => {
    const ana = await people.open(1440, 900);
    await teamTest.step(
      "the owner writes a roadmap in a teamspace",
      async () => {
        await setUpOwner(ana, team.setupLink);
        await newTeamspace(ana, "Studio");
        await newPage(ana, "Roadmap", "Ship the editor.");
        await expect(editor(ana)).toContainText("Ship the editor.");
      },
    );

    let invitation = "";
    await teamTest.step("the owner invites an editor", async () => {
      const dialog = await openShare(ana);
      invitation = await createInvitation(dialog);
      await ana.keyboard.press("Escape");
    });
    const benPage = await people.open(1024, 768);
    await teamTest.step("the editor joins and opens the roadmap", async () => {
      await benPage.goto(invitation);
      await fillAccount(benPage, ben);
      await benPage
        .getByRole("button", { name: "Create account and join" })
        .click();
      await expect(switcher(benPage)).toContainText("Studio");
      await expect(pageTitle(benPage)).toHaveText("Roadmap");
    });

    const computer = await teamTest.step(
      "the owner approves the computer that ran conotes connect",
      async () => {
        const connected = await pairComputer(ana, team, "Studio");
        expect(connected.mirror.folder).toMatch(/CoNotes\/Studio$/);
        await expect
          .poll(() =>
            readFile(join(connected.mirror.folder, "Roadmap.md"), "utf8"),
          )
          .toContain("Ship the editor.");
        return connected;
      },
    );

    await teamTest.step(
      "Settings shows the computer and its mirror",
      async () => {
        await showSidebar(ana);
        await ana.getByRole("button", { name: "Computers" }).click();
        const dialog = ana.getByRole("dialog", { name: "Computers" });
        const card = dialog.getByRole("region", { name: computerName });
        await expect(card).toContainText("Online");
        await expect(card).toContainText("mirrors this workspace in");
        await expect(card).toContainText("Studio");
        await expect(
          card.getByRole("button", { name: "Remove" }),
        ).toBeVisible();
        await expectAccessible(ana);
        await ana.keyboard.press("Escape");
      },
    );

    await teamTest.step(
      "the agent on that computer is in the picker and edits live",
      async () => {
        await ana.getByRole("treeitem", { name: "Roadmap" }).click();
        await ana.getByRole("button", { name: "Chat and comments" }).click();
        await chatPanel(ana).getByRole("tab", { name: "Chat" }).click();
        await chatPanel(ana)
          .getByRole("button", { name: "Fake agent", exact: true })
          .click();
        await expect(
          ana.getByRole("menuitemcheckbox", { name: /^Fake agent/ }),
        ).toBeVisible();
        await ana.keyboard.press("Escape");
        await ask(ana, "Rewrite the Q1 line");
        await expect(ana.locator(".remote-caret.is-agent")).toContainText(
          "Fake agent",
        );
        await expect(editor(benPage)).toContainText(liveLine);
        await expect(
          chatPanel(ana).getByText("Rewrote the Q1 line."),
        ).toBeVisible();
        await expect(editor(ana)).toContainText(liveLine);
        await expect
          .poll(() =>
            readFile(join(computer.mirror.folder, "Roadmap.md"), "utf8"),
          )
          .toContain(liveLine);
      },
    );

    await teamTest.step("undo puts the line back for everyone", async () => {
      await chatPanel(ana)
        .getByRole("button", { name: "Undo changes" })
        .click();
      await expect(chatPanel(ana).getByText("Changes undone.")).toBeVisible();
      await expect(editor(benPage)).not.toContainText(liveLine);
      await expect(editor(benPage)).toContainText("Ship the editor.");
      await expect(editor(ana)).toContainText("Ship the editor.");
      await expect
        .poll(() =>
          readFile(join(computer.mirror.folder, "Roadmap.md"), "utf8"),
        )
        .not.toContain(liveLine);
    });

    await teamTest.step("removing the computer disconnects it", async () => {
      await showSidebar(ana);
      await ana.getByRole("button", { name: "Computers" }).click();
      const dialog = ana.getByRole("dialog", { name: "Computers" });
      await dialog.getByRole("button", { name: "Remove" }).click();
      await dialog
        .getByRole("button", { name: `Remove ${computerName}` })
        .click();
      await expect(computer.ended).resolves.toBe("revoked");
      await expect(
        dialog.getByRole("region", { name: computerName }),
      ).toHaveCount(0);
    });
  },
);
