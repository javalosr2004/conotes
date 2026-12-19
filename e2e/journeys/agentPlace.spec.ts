import type { Page } from "@playwright/test";
import { commentMentioning, thread } from "../support/commentSteps";
import { threadReply } from "../support/fakeAgent";
import { approveFromHome, chooseRemoteAgents } from "../support/homeSteps";
import { chatPanel } from "../support/placesLooks";
import { startHome } from "../support/startHome";
import {
  newPage,
  newTeamspace,
  openSwitcher,
  setUpOwner,
  showSidebar,
} from "../support/teamSteps";
import { expect, teamTest } from "../support/teamTest";
import { expectAccessible } from "../support/test";

async function openSettings(page: Page): Promise<void> {
  await page.getByRole("button", { name: "More for Studio" }).click();
  await page
    .getByRole("menuitem", { name: "What it may do on this computer" })
    .click();
}

teamTest(
  "@team a person keeps their agents on this computer and can allow remote use again",
  async ({ team, people }) => {
    const ana = await people.open(1440, 900);
    const home = await startHome();
    try {
      const local = await people.open(1440, 900);
      await teamTest.step("a computer joins the team server", async () => {
        await setUpOwner(ana, team.setupLink);
        await newTeamspace(ana, "Studio");
        await newPage(ana, "Roadmap", "Ship the editor.");
        await local.goto(home.link);
        await local.getByRole("button", { name: "Join a team server" }).click();
        await local.getByLabel("Team server link").fill(team.url);
        await expect(
          local.getByRole("radio", { name: /^Only on this computer/ }),
        ).toBeChecked();
        await expectAccessible(local);
        await chooseRemoteAgents(local);
        await local.getByRole("button", { name: "Join", exact: true }).click();
        await expect.poll(() => home.opened.length).toBe(1);
        await approveFromHome(ana, home.opened[0] ?? "", "Studio");
        await expect(local.getByText("Connected")).toBeVisible();
      });

      await teamTest.step("one click keeps the agents here", async () => {
        await openSettings(local);
        await expectAccessible(local);
        await local.getByRole("button", { name: "Keep them here" }).click();
        await expect(
          local.getByText("Your agents stay on this computer"),
        ).toBeVisible();
        await expect(local.getByRole("switch")).toHaveCount(0);
        await expectAccessible(local);
        await local.getByRole("button", { name: "Close" }).click();
        await expect(local.getByText("Agents stay here")).toBeVisible();
      });

      await teamTest.step(
        "an agent mentioned here answers in the team's thread",
        async () => {
          await ana.getByRole("button", { name: "Open Studio" }).click();
          await showSidebar(ana);
          await ana.getByRole("treeitem", { name: "Roadmap" }).click();
          const opened = local.waitForEvent("popup");
          await local.getByRole("link", { name: /Studio/ }).click();
          const inside = await opened;
          expect(inside.url().startsWith(home.url)).toBe(true);
          await showSidebar(inside);
          await inside.getByRole("treeitem", { name: "Roadmap" }).click();
          await commentMentioning(inside, "Fake agent", "answer in the thread");
          await expect(thread(inside).getByText(threadReply)).toBeVisible();
          await ana
            .locator(".comment-mark, .comment-highlight")
            .first()
            .click();
          await expect(thread(ana).getByText(threadReply)).toBeVisible();
          await inside.close();
        },
      );

      await teamTest.step(
        "remote use needs the server's address typed",
        async () => {
          await openSettings(local);
          await local.getByRole("button", { name: "Allow remote use" }).click();
          const ask = local.getByRole("dialog", {
            name: /^Use your agents from/,
          });
          const typed = ask.getByRole("textbox");
          const allow = ask.getByRole("button", { name: "Allow remote use" });
          await expectAccessible(local);
          const { host } = new URL(team.url);
          await typed.fill(host);
          await allow.click();
          await expect(
            local.getByText(`Your agents also work from ${host}`),
          ).toBeVisible();
          await local.getByRole("button", { name: "Close" }).click();
        },
      );

      await teamTest.step(
        "web chats and chats only here sit side by side",
        async () => {
          const opened = local.waitForEvent("popup");
          await local.getByRole("link", { name: /Studio/ }).click();
          const inside = await opened;
          await inside
            .getByRole("button", { name: "Chat", exact: true })
            .click();
          const chats = chatPanel(inside);
          const ask = async (agent: string, text: string) => {
            await chats.getByRole("button", { name: "New chat" }).click();
            await chats.locator(".agent-pick").first().click();
            await inside
              .getByRole("menuitemcheckbox", { name: agent, exact: true })
              .click();
            const composer = chats.getByRole("textbox", { name: /^Message/ });
            await composer.fill(text);
            await composer.press("Enter");
            await expect(
              chats.getByText("Here is a streamed reply."),
            ).toBeVisible();
          };
          await ask("Fake agent", "From the web");
          await ask("Fake agent, only on this computer", "Kept here");
          await chats.getByRole("button", { name: "All chats" }).click();
          const list = chats.getByRole("list", { name: "Chats" });
          await expect(
            list.getByRole("button", { name: /Kept here/ }),
          ).toContainText("Only here");
          await expect(
            list.getByRole("button", { name: /From the web/ }),
          ).not.toContainText("Only here");
          await expectAccessible(inside);
          await ana.getByRole("button", { name: "Chat", exact: true }).click();
          const theirs = chatPanel(ana);
          const all = theirs.getByRole("button", { name: "All chats" });
          if (await all.isVisible()) await all.click();
          await expect(
            theirs.getByRole("button", { name: /From the web/ }),
          ).toBeVisible();
          await expect(theirs.getByText("Kept here")).toHaveCount(0);
          await inside.close();
        },
      );

      await teamTest.step(
        "the server's owner turns remote agents off for everyone",
        async () => {
          await openSwitcher(ana);
          await ana.getByRole("menuitem", { name: "Server settings…" }).click();
          const allowed = ana.getByRole("switch", {
            name: "Allow remote agents",
          });
          await expect(allowed).toBeChecked();
          await expectAccessible(ana);
          await allowed.click();
          await expect(allowed).not.toBeChecked();
          await expect(local.getByText("Agents stay here")).toBeVisible();
          await openSettings(local);
          await expect(
            local.getByText("does not allow remote use"),
          ).toBeVisible();
          await expect(
            local.getByRole("button", { name: "Allow remote use" }),
          ).toHaveCount(0);
        },
      );
    } finally {
      await home.close();
    }
  },
);
