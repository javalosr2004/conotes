import { openApp } from "../support/app";
import { sidePanel } from "../support/jobSteps";
import {
  askLongQuestion,
  overflowsOfPanel,
  runLongJob,
} from "../support/longLooks";
import { screens } from "../support/screens";
import { expect, expectAccessible, test } from "../support/test";

test.use({ fixture: "agents" });

for (const screen of screens) {
  test(`long paths, commands and tables stay inside the chat panel at ${String(screen.width)}`, async ({
    page,
    step,
  }) => {
    await page.setViewportSize(screen);
    await openApp(page, "/Roadmap");

    await step("a reply full of long words fits the panel", async () => {
      await askLongQuestion(page);
      expect.soft(await overflowsOfPanel(page)).toEqual([]);
      await expectAccessible(page);
    });

    await step("the permission prompt shows the whole command", async () => {
      const prompt = sidePanel(page).locator(".prompt-card", {
        hasText: "wants to",
      });
      await expect(prompt).toContainText("--test-name-pattern=");
      await prompt.getByRole("button", { name: /^Allow/ }).click();
    });

    await step("a question with long choices fits the panel", async () => {
      const question = sidePanel(page).getByRole("region", {
        name: /asks: Should the config/,
      });
      await question.getByRole("button", { name: /^Keep/ }).waitFor();
      expect.soft(await overflowsOfPanel(page)).toEqual([]);
      await question.getByRole("button", { name: /^Keep/ }).click();
      await sidePanel(page).getByText("Kept it.").waitFor();
      expect.soft(await overflowsOfPanel(page)).toEqual([]);
    });

    await step("a job with a long name fits the panel", async () => {
      await runLongJob(page);
      expect.soft(await overflowsOfPanel(page)).toEqual([]);
      await sidePanel(page).getByRole("button", { name: "All chats" }).click();
      expect.soft(await overflowsOfPanel(page)).toEqual([]);
      await sidePanel(page)
        .getByRole("button", { name: "Jobs", exact: true })
        .click();
      expect.soft(await overflowsOfPanel(page)).toEqual([]);
    });
  });
}
