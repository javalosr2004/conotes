import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { editor } from "../support/app";
import { liveLine, lockedKey } from "../support/fakeAgent";
import { computerName } from "../support/startTeam";
import { expectAccessible } from "../support/test";
import { expect, teamTest } from "../support/teamTest";
import {
  approvePairing,
  createInvitation,
  fillAccount,
  newPage,
  newTeamspace,
  openPageNamed,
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
  return page.getByRole("complementary", { name: "Chat" });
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
      await openPageNamed(benPage, "Roadmap");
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
        await ana.getByRole("button", { name: "Chat", exact: true }).click();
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

    await teamTest.step(
      "connecting it again tells the owner which computer comes back",
      async () => {
        await team.reconnect(computer, async (link, code) => {
          await ana.goto(link);
          await expect(
            ana.getByText(`This reconnects ${computerName} in Studio.`),
          ).toBeVisible();
          await expectAccessible(ana);
          await approvePairing(ana, link, code, "Studio");
        });
      },
    );
  },
);

teamTest(
  "@team the owner signs a paired computer's agent in from the web with an API key, then a turn runs",
  async ({ team, people }) => {
    const ana = await people.open(1440, 900);
    await teamTest.step("the owner pairs a computer", async () => {
      await setUpOwner(ana, team.setupLink);
      await newTeamspace(ana, "Studio");
      await newPage(ana, "Roadmap", "Ship the editor.");
      await pairComputer(ana, team, "Studio");
    });

    await teamTest.step("a turn on the signed-out agent waits", async () => {
      await ana.getByRole("treeitem", { name: "Roadmap" }).click();
      await ana.getByRole("button", { name: "Chat", exact: true }).click();
      await chatPanel(ana)
        .getByRole("button", { name: "Fake agent", exact: true })
        .click();
      await ana.getByRole("menuitemcheckbox", { name: /^Fake locked/ }).click();
      await ask(ana, "Say hello");
      await expect(
        chatPanel(ana).getByText(
          `Waiting for you to sign in to Fake locked on ${computerName}`,
        ),
      ).toBeVisible();
    });

    const panel = ana.getByRole("region", { name: "Sign in to Fake locked" });
    await teamTest.step(
      "Sign in says whose computer keeps the sign-in",
      async () => {
        await chatPanel(ana).getByRole("button", { name: "Sign in" }).click();
        await expect(panel).toContainText(
          `On ${computerName}, your computer. The sign-in is kept there, not on the CoNotes server.`,
        );
        await panel.getByRole("button", { name: /Use an API key/ }).click();
        await expect(panel).toContainText(
          `Encrypted in this browser for ${computerName}`,
        );
        await expectAccessible(ana);
      },
    );

    await teamTest.step(
      "the key signs the agent in and the turn runs",
      async () => {
        await panel.getByLabel("API key").fill(lockedKey);
        await panel.getByRole("button", { name: "Sign in" }).click();
        await expect(panel).toContainText(
          `Signed in. Fake locked is ready on ${computerName}.`,
        );
        await ana.keyboard.press("Escape");
        await expect(
          chatPanel(ana).getByText("Here is a streamed reply."),
        ).toBeVisible();
      },
    );
  },
);
