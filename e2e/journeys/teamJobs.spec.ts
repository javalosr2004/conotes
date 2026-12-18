import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { runtimeSettingsFileSchema } from "@conotes/protocol";
import { digestReply } from "../support/fakeAgent";
import { createJob, openChatPanel, sidePanel } from "../support/jobSteps";
import { computerName, teamStartsAt } from "../support/startTeam";
import type { Team } from "../support/startTeam";
import { expectAccessible } from "../support/test";
import { expect, teamTest } from "../support/teamTest";
import type { People } from "../support/teamTest";
import {
  conotesOn,
  createInvitation,
  fillAccount,
  newPage,
  newTeamspace,
  onThisComputer,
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

async function ownerWithRoadmap(page: Page, team: Team): Promise<void> {
  await setUpOwner(page, team.setupLink);
  await newTeamspace(page, "Studio");
  await newPage(page, "Roadmap", "Ship the editor.");
}

async function inviteBen(ana: Page, people: People): Promise<Page> {
  const invitation = await createInvitation(await openShare(ana));
  await ana.keyboard.press("Escape");
  const page = await people.open(1024, 768);
  await page.clock.setFixedTime(teamStartsAt);
  await page.goto(invitation);
  await fillAccount(page, ben);
  await page.getByRole("button", { name: "Create account and join" }).click();
  await expect(switcher(page)).toContainText("Studio");
  return page;
}

async function openComputers(page: Page): Promise<Locator> {
  await showSidebar(page);
  await page.getByRole("button", { name: "Computers" }).click();
  return page.getByRole("dialog", { name: "Computers" });
}

async function ask(page: Page, text: string): Promise<void> {
  await openChatPanel(page);
  const composer = sidePanel(page).getByRole("textbox", { name: /^Message/ });
  await composer.fill(text);
  await composer.press("Enter");
}

teamTest(
  "@team a scheduled job runs on a shared, always-on computer and its chat shows the run",
  async ({ team, people }) => {
    const ana = await people.open(1440, 900);
    await teamTest.step(
      "the owner pairs a computer and shares it from CoNotes on that computer",
      async () => {
        await ownerWithRoadmap(ana, team);
        const computer = await pairComputer(ana, team, "Studio");
        const dialog = await openComputers(ana);
        await expect(
          dialog.getByRole("switch", { name: /^Share / }),
        ).toHaveCount(0);
        await expect(dialog).toContainText(
          "Only you can use this computer's agents.",
        );
        await expect(dialog).toContainText(
          `Only ${computerName} can change these`,
        );
        await ana.keyboard.press("Escape");
        const local = await people.open(1440, 900);
        const settings = await onThisComputer(local, team, computer);
        const share = settings.getByRole("switch", {
          name: "Share this computer with Studio",
        });
        await expect(share).not.toBeChecked();
        await share.click();
        await expect(share).toBeChecked();
        await expectAccessible(local);
        await local.close();
        const shared = await openComputers(ana);
        await expect(shared).toContainText(
          "Members can run agents and jobs here.",
        );
        await expect(
          shared.getByRole("link", { name: "Change on this computer" }),
        ).toBeVisible();
        await expectAccessible(ana);
        await ana.keyboard.press("Escape");
      },
    );

    const benPage = await teamTest.step("an editor joins", () =>
      inviteBen(ana, people),
    );

    await teamTest.step(
      "the editor sees the shared computer but cannot change it",
      async () => {
        const dialog = await openComputers(benPage);
        await expect(
          dialog.getByRole("heading", { name: "Shared with you" }),
        ).toBeVisible();
        await expect(dialog).toContainText(computerName);
        await expect(dialog.getByRole("switch")).toHaveCount(0);
        await benPage.keyboard.press("Escape");
      },
    );

    await teamTest.step(
      "the editor schedules a weekday digest on the shared computer",
      async () => {
        const bar = await createJob(benPage, {
          name: "Morning digest",
          prompt: "Write the morning digest from yesterday's changes.",
          repeat: "Weekdays",
          time: "09:00",
        });
        await expect(bar).toContainText(
          "Weekdays at 9:00 AM · next today at 9:00 AM",
        );
        await expect(sidePanel(benPage).locator(".job-run")).toHaveCount(0);
        await expectAccessible(benPage);
      },
    );

    await teamTest.step(
      "at nine the job runs and its chat shows the run",
      async () => {
        team.clock.set("2027-01-04T09:00:00.000Z");
        const run = sidePanel(benPage).locator(".job-run");
        await expect(run).toHaveCount(1);
        await expect(run).toContainText(
          "Morning digest scheduled for Jan 4, 9:00 AM",
        );
        await expect(sidePanel(benPage).getByText(digestReply)).toBeVisible();
        await benPage.clock.setFixedTime("2027-01-04T09:01:00.000Z");
        await expect(
          sidePanel(benPage).getByRole("region", { name: "Job" }),
        ).toContainText("next tomorrow at 9:00 AM");
      },
    );

    await teamTest.step("pausing stops the next run", async () => {
      const bar = sidePanel(benPage).getByRole("region", { name: "Job" });
      await bar.getByRole("button", { name: "Job actions" }).click();
      await benPage.getByRole("menuitem", { name: "Pause" }).click();
      await expect(bar).toContainText("Paused · Weekdays at 9:00 AM");
      team.clock.set("2027-01-05T09:00:00.000Z");
      await bar.getByRole("button", { name: "Resume" }).waitFor();
      await expect(sidePanel(benPage).locator(".job-run")).toHaveCount(1);
    });
  },
);

teamTest(
  "@team an agent sets up a job from its chat, the job shows in the chat list, and its run shows in the job's chat",
  async ({ team, people }) => {
    const ana = await people.open(1440, 900);
    await ana.clock.setFixedTime(teamStartsAt);
    await teamTest.step("the owner pairs a computer", async () => {
      await ownerWithRoadmap(ana, team);
      await pairComputer(ana, team, "Studio");
    });

    await teamTest.step(
      "asked to, the agent asks first and then creates the job",
      async () => {
        await ask(ana, "Set up an hourly digest job");
        const allow = sidePanel(ana)
          .getByRole("button", { name: /^Allow/ })
          .first();
        await allow.click();
        await expect(
          sidePanel(ana).getByText("The job is set up."),
        ).toBeVisible();
      },
    );

    await teamTest.step(
      "the job is in the chat list with its next run",
      async () => {
        await sidePanel(ana).getByRole("button", { name: "All chats" }).click();
        const row = sidePanel(ana).getByRole("button", {
          name: /^Hourly digest/,
        });
        await expect(row).toContainText("Next today at 9:00 AM");
        await expectAccessible(ana);
        await row.click();
        await expect(
          sidePanel(ana).getByRole("region", { name: "Job" }),
        ).toContainText("Every hour at :00");
      },
    );

    await teamTest.step(
      "on the hour it runs, and the run shows in its chat",
      async () => {
        team.clock.set("2027-01-04T09:00:00.000Z");
        const run = sidePanel(ana).locator(".job-run");
        await expect(run).toHaveCount(1);
        await expect(run).toContainText(
          "Hourly digest scheduled for Jan 4, 9:00 AM",
        );
        await expect(sidePanel(ana).getByText(digestReply)).toBeVisible();
      },
    );
  },
);

teamTest(
  "@team a turn waits for its offline computer, can be cancelled, and runs when the computer is back",
  async ({ team, people }) => {
    const ana = await people.open(1440, 900);
    let computer = await teamTest.step(
      "the owner pairs a computer",
      async () => {
        await ownerWithRoadmap(ana, team);
        return pairComputer(ana, team, "Studio");
      },
    );

    await teamTest.step("a chat runs while the computer is on", async () => {
      await ask(ana, "Say hello");
      await expect(
        sidePanel(ana).getByText("Here is a streamed reply."),
      ).toBeVisible();
    });

    await teamTest.step(
      "with the computer off, a turn says what it waits for",
      async () => {
        await computer.close();
        await expect(
          sidePanel(ana).getByRole("button", {
            name: "Fake agent",
            exact: true,
          }),
        ).toBeVisible();
        await ask(ana, "Say hello while it is off");
        await expect(
          sidePanel(ana).getByText(`Waiting for ${computerName}`),
        ).toBeVisible();
        await expectAccessible(ana);
      },
    );

    await teamTest.step("the waiting turn can be cancelled", async () => {
      await sidePanel(ana).getByRole("button", { name: "Cancel" }).click();
      await expect(
        sidePanel(ana).getByText("Stopped.", { exact: true }),
      ).toBeVisible();
    });

    await teamTest.step(
      "a turn queued while off runs when the computer is back",
      async () => {
        await ask(ana, "Say hello once it is back");
        await expect(
          sidePanel(ana).getByText(`Waiting for ${computerName}`),
        ).toBeVisible();
        computer = await team.reconnect(computer);
        await expect(
          sidePanel(ana).getByText("Here is a streamed reply."),
        ).toHaveCount(2);
        await expect(
          sidePanel(ana).getByText(`Waiting for ${computerName}`),
        ).toHaveCount(0);
      },
    );
  },
);

teamTest(
  "@team the owner lets members' agents run without limits only after confirming",
  async ({ team, people }) => {
    const ana = await people.open(1440, 900);
    const local = await people.open(1440, 900);
    const { dialog, home } = await teamTest.step(
      "the owner shares a computer from CoNotes on it, held to its limits",
      async () => {
        await ownerWithRoadmap(ana, team);
        const computer = await pairComputer(ana, team, "Studio");
        const settings = await onThisComputer(local, team, computer);
        await settings
          .getByRole("switch", { name: "Share this computer with Studio" })
          .click();
        await expect(
          settings.getByRole("switch", { name: /without limits/ }),
        ).not.toBeChecked();
        await expect(settings).toContainText(
          "can't run commands on this computer",
        );
        return { dialog: settings, home: team.homeOf(computer) };
      },
    );
    const unlimited = dialog.getByRole("switch", { name: /without limits/ });
    const confirm = local.getByRole("dialog", {
      name: "Let members' agents run without limits?",
    });

    await teamTest.step(
      "turning it on asks first, and Cancel keeps it off",
      async () => {
        await unlimited.click();
        await expect(confirm).toBeVisible();
        await expect(confirm).toContainText(
          "Members' agents will run as you on this computer. They can read any file you can, run commands, and use your agent sign-ins. Only turn this on for people you trust with this computer.",
        );
        await expect(
          confirm.getByRole("button", { name: "Cancel" }),
        ).toBeFocused();
        await expectAccessible(local);
        await confirm.getByRole("button", { name: "Cancel" }).click();
        await expect(confirm).toHaveCount(0);
        await expect(unlimited).not.toBeChecked();
      },
    );

    await teamTest.step(
      "Allow turns it on, the switch says so, and the team sees it",
      async () => {
        await unlimited.click();
        await confirm.getByRole("button", { name: "Allow" }).click();
        await expect(unlimited).toBeChecked();
        await expect(dialog).toContainText(
          "Their agents run without limits: they can read any file you can and run commands.",
        );
        await expectAccessible(local);
        const computers = await openComputers(ana);
        await expect(computers).toContainText(
          "Their agents run without limits",
        );
        await ana.keyboard.press("Escape");
      },
    );

    await teamTest.step("turning it off needs no confirmation", async () => {
      await unlimited.click();
      await expect(confirm).toHaveCount(0);
      await expect(unlimited).not.toBeChecked();
      await expect(dialog).toContainText("can't run commands on this computer");
    });

    await teamTest.step(
      "changes from the command line show in the open dialog, and a change there keeps them",
      async () => {
        await conotesOn(home, "computer", "limits", team.url, "off", "--yes");
        await expect(unlimited).toBeChecked({ timeout: 10_000 });
        await conotesOn(home, "computer", "limits", team.url, "on");
        await expect(unlimited).not.toBeChecked({ timeout: 10_000 });
        const allowAll = dialog.getByRole("radio", {
          name: /^Allow everything/,
        });
        await allowAll.check();
        await expect(allowAll).toBeChecked();
        const origin = new URL(team.url).origin;
        await expect
          .poll(async () => {
            const file = runtimeSettingsFileSchema.parse(
              JSON.parse(
                await readFile(join(home, ".conotes", "runtime.json"), "utf8"),
              ),
            );
            return file.servers[origin];
          })
          .toEqual({
            permissionDefault: "allow-all",
            agentHandoffs: 10,
            membersUnlimited: false,
            shared: true,
          });
        await expect(unlimited).not.toBeChecked();
        await expect(allowAll).toBeChecked();
      },
    );
  },
);
