import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import {
  newPage,
  newTeamspace,
  openSwitcher,
  owner,
  setUpOwner,
  signIn,
  switcher,
} from "../support/teamSteps";
import { teamTest } from "../support/teamTest";

async function expectOpen(page: Page, title: string): Promise<void> {
  await expect(
    page.locator(".page-view:not([hidden]) .conotes-title"),
  ).toHaveText(title);
}

teamTest(
  "the server's address opens the last workspace, and each workspace its last page",
  async ({ team, people }) => {
    const ana = await people.open(1440, 900);
    await setUpOwner(ana, team.setupLink);
    await newTeamspace(ana, "Garden");
    await newPage(ana, "Beds", "Tomatoes.");
    await newTeamspace(ana, "Studio");
    await newPage(ana, "Roadmap", "Ship the editor.");

    await teamTest.step(
      "a new tab continues where the last one was",
      async () => {
        const again = await ana.context().newPage();
        await again.goto(team.url);
        await expect(switcher(again)).toContainText("Studio");
        await expectOpen(again, "Roadmap");
        await again.close();
      },
    );

    await teamTest.step(
      "switching back opens that workspace's page",
      async () => {
        await openSwitcher(ana);
        await ana.getByRole("menuitemcheckbox", { name: "Garden" }).click();
        await expect(switcher(ana)).toContainText("Garden");
        await expectOpen(ana, "Beds");
        await ana.goto(team.url);
        await expect(switcher(ana)).toContainText("Garden");
        await expectOpen(ana, "Beds");
      },
    );

    await teamTest.step("a link to another page still wins", async () => {
      await ana.getByRole("treeitem", { name: "Welcome" }).click();
      await expectOpen(ana, "Welcome");
      const link = ana.url();
      await ana.getByRole("treeitem", { name: "Beds" }).click();
      await expectOpen(ana, "Beds");
      await ana.goto(link);
      await expectOpen(ana, "Welcome");
    });

    await teamTest.step("a page trashed meanwhile is skipped", async () => {
      await ana.getByRole("treeitem", { name: "Beds" }).click();
      await expectOpen(ana, "Beds");
      await ana.goto("about:blank");
      const elsewhere = await people.open(1440, 900);
      await elsewhere.goto(team.url);
      await signIn(elsewhere, owner);
      await openSwitcher(elsewhere);
      await elsewhere.getByRole("menuitemcheckbox", { name: "Garden" }).click();
      await expectOpen(elsewhere, "Welcome");
      const beds = elsewhere.getByRole("treeitem", { name: "Beds" });
      await beds.click({ button: "right" });
      await elsewhere.getByRole("menuitem", { name: "Move to trash" }).click();
      await expect(beds).toHaveCount(0);
      await ana.goto(team.url);
      await expect(switcher(ana)).toContainText("Garden");
      await expectOpen(ana, "Welcome");
    });
  },
);
