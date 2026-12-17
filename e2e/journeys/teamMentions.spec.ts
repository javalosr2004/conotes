import { editor, pageTitle } from "../support/app";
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
  switcher,
} from "../support/teamSteps";

const ben = {
  name: "Ben Ito",
  email: "ben@example.com",
  password: "another long one",
};

teamTest(
  "@team a person mentioned on a page finds it in their inbox",
  async ({ team, people }) => {
    const ana = await people.open(1440, 900);
    await teamTest.step("the owner starts a page and invites Ben", async () => {
      await setUpOwner(ana, team.setupLink);
      await newTeamspace(ana, "Studio");
      await pairComputer(ana, team, "Studio");
      await newPage(ana, "Notes", "Loose ends");
      await newPage(ana, "Plan", "Ship the plan");
    });

    let invitation = "";
    await teamTest.step("an invitation is made", async () => {
      invitation = await createInvitation(await openShare(ana));
      await ana.keyboard.press("Escape");
    });

    const second = await people.open(1024, 768);
    await teamTest.step("Ben joins and sees nothing new", async () => {
      await second.goto(invitation);
      await fillAccount(second, ben);
      await second
        .getByRole("button", { name: "Create account and join" })
        .click();
      await expect(switcher(second)).toContainText("Studio");
      await second.getByRole("treeitem", { name: "Notes" }).click();
      await expect(pageTitle(second)).toHaveText("Notes");
      await expect(
        second.getByRole("button", { name: "Inbox", exact: true }),
      ).toBeVisible();
    });

    await teamTest.step("Ana mentions Ben from the picker", async () => {
      await editor(ana).click();
      await ana.keyboard.press("ControlOrMeta+End");
      await ana.keyboard.press("Enter");
      await ana.keyboard.type("Over to @Be");
      const picker = ana.getByRole("listbox", { name: "Mention" });
      await expect(picker.getByRole("option")).toHaveCount(1);
      await expect(picker.getByRole("option")).toContainText("Ben Ito");
      await expectAccessible(ana);
      await ana.keyboard.press("Enter");
      await ana.keyboard.type("for review");
      await expect(
        editor(ana).locator('a[href^="mention:person/"]'),
      ).toHaveText("@Ben Ito");
    });

    await teamTest.step(
      "Ben's inbox shows the mention and opens it",
      async () => {
        const bell = second.getByRole("button", { name: "Inbox, 1 new" });
        await expect(bell).toBeVisible();
        await expect(second).toHaveTitle("(1) CoNotes");
        await bell.click();
        const item = second.getByRole("menuitem", {
          name: /Ana Ortiz mentioned you · Plan/,
        });
        await expect(item).toBeVisible();
        await expectAccessible(second);
        await item.click();
        await expect(pageTitle(second)).toHaveText("Plan");
        await expect(
          second.getByRole("button", { name: "Inbox", exact: true }),
        ).toBeVisible();
        await expect(second).toHaveTitle("CoNotes");
      },
    );

    await teamTest.step("Ana's own inbox stays empty", async () => {
      await expect(
        ana.getByRole("button", { name: "Inbox", exact: true }),
      ).toBeVisible();
    });
  },
);
