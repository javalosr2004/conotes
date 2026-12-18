import { expect } from "@playwright/test";
import type { Locator } from "@playwright/test";
import {
  createInvitation,
  fillAccount,
  newTeamspace,
  openSwitcher,
  setUpOwner,
  switcher,
} from "../support/teamSteps";
import { teamTest } from "../support/teamTest";
import { expectAccessible } from "../support/test";

teamTest(
  "@team an owner adds someone already on the server, who sees the teamspace at once",
  async ({ team, people }) => {
    const ana = await people.open(1440, 900);
    const ben = await people.open(1024, 768);
    const invite = async (): Promise<Locator> => {
      await openSwitcher(ana);
      await ana.getByRole("menuitem", { name: "Invite people…" }).click();
      return ana.getByRole("dialog", { name: "Invite people" });
    };
    await teamTest.step("Ben has an account from one teamspace", async () => {
      await setUpOwner(ana, team.setupLink);
      await newTeamspace(ana, "Studio");
      const dialog = await invite();
      await expect(dialog.getByLabel("Person to add")).toHaveCount(0);
      await ben.goto(await createInvitation(dialog));
      await ana.keyboard.press("Escape");
      await fillAccount(ben, {
        name: "Ben",
        email: "ben@example.com",
        password: "a long password",
      });
      await ben
        .getByRole("button", { name: "Create account and join" })
        .click();
      await expect(switcher(ben)).toContainText("Studio");
    });

    await teamTest.step("the owner picks them for another one", async () => {
      await newTeamspace(ana, "Garden");
      const dialog = await invite();
      await dialog
        .getByLabel("Person to add")
        .selectOption({ label: "Ben · ben@example.com" });
      await expectAccessible(ana);
      await dialog.getByRole("button", { name: "Add", exact: true }).click();
      await expect(dialog.getByText("Ben can open Garden now.")).toBeVisible();
      await expectAccessible(ana);
    });

    await teamTest.step("Ben opens it without a link", async () => {
      await openSwitcher(ben);
      await ben.getByRole("menuitemcheckbox", { name: "Garden" }).click();
      await expect(switcher(ben)).toContainText("Garden");
    });
  },
);
