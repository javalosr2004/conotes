import { expect } from "@playwright/test";
import { openSwitcher, setUpOwner } from "../support/teamSteps";
import { teamTest } from "../support/teamTest";
import { expectAccessible } from "../support/test";
import { newest, serveUpdates } from "../support/updateSteps";

teamTest(
  "the server's owner checks for updates and sees when one is available",
  async ({ team, people }) => {
    const ana = await people.open(1440, 900);
    const npm = await serveUpdates(ana);
    await setUpOwner(ana, team.setupLink);
    const dialog = ana.getByRole("dialog", { name: "CoNotes updates" });

    await teamTest.step(
      "with nothing new, the menu offers a check",
      async () => {
        await openSwitcher(ana);
        await ana.getByRole("menuitem", { name: "Check for updates…" }).click();
        await expect(dialog.getByRole("status")).toContainText(
          "the newest version",
        );
        await expectAccessible(ana);
      },
    );

    await teamTest.step("checking again finds a release just out", async () => {
      npm.publish();
      await dialog.getByRole("button", { name: "Check again" }).click();
      await expect(dialog.getByRole("status")).toContainText(
        `CoNotes ${newest} is out`,
      );
      await expect(
        dialog.getByRole("button", { name: `Update to ${newest}` }),
      ).toBeEnabled();
      await expectAccessible(ana);
    });

    await teamTest.step("the menu then says so", async () => {
      await dialog.getByRole("button", { name: "Close" }).click();
      await openSwitcher(ana);
      await expect(
        ana.getByRole("menuitem", { name: /^Update available/ }),
      ).toContainText(newest);
    });
  },
);
