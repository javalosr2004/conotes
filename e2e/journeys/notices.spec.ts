import { rm } from "node:fs/promises";
import { join } from "node:path";
import { openApp, tabs } from "../support/app";
import { screenFor } from "../support/screens";
import { startApp } from "../support/startApp";
import { expect, expectAccessible, test } from "../support/test";

for (const width of [390, 1440]) {
  test(`problems from the server show calmly at ${width}`, async ({
    page,
    socket,
    step,
  }) => {
    await page.setViewportSize(screenFor(width));
    const quickApp = await startApp("notebook", { missingGraceMs: 300 });
    try {
      const notices = page.getByRole("region", { name: "Notices" });

      await step(
        "a failed request says what failed and what to do",
        async () => {
          await page.goto(quickApp.link);
          await openApp(page, `${quickApp.url}/Garden`);
          socket.sendToServer({
            v: 1,
            type: "page.rename",
            path: "Nowhere.md",
            title: "Somewhere",
          });
          await expect(notices.getByRole("status")).toContainText(
            "Could not rename the page",
          );
          await expect(notices).toContainText("Check the sidebar");
          await expectAccessible(page);
        },
      );

      await step(
        "a page deleted outside CoNotes closes and says so",
        async () => {
          await rm(join(quickApp.folder, "Garden.md"));
          await expect(notices).toContainText(
            "“Garden” was deleted outside CoNotes",
          );
          await expect(
            tabs(page).getByRole("tab", { name: "Garden" }),
          ).toHaveCount(0);
        },
      );

      await step("notices can be dismissed", async () => {
        await page
          .getByRole("button", { name: /Dismiss: Could not rename/ })
          .click();
        await expect(notices).not.toContainText("Could not rename");
      });
    } finally {
      await quickApp.close();
    }
  });
}
