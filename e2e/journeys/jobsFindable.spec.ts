import type { Page } from "@playwright/test";
import { openApp } from "../support/app";
import { digestReply } from "../support/fakeAgent";
import { fillJob, sidePanel } from "../support/jobSteps";
import { expect, expectAccessible, test } from "../support/test";

test.use({ fixture: "agents", timezoneId: "Europe/Berlin" });

const digest = {
  name: "Morning digest",
  prompt: "Write the morning digest from yesterday's changes.",
  repeat: "Weekdays",
  time: "09:00",
};

function jobsList(page: Page) {
  return sidePanel(page).getByRole("list", { name: "Jobs" });
}

for (const width of [1440, 390]) {
  test(`a newcomer finds jobs from the first screen and makes one at ${String(width)}`, async ({
    page,
    step,
  }) => {
    await page.setViewportSize({ width, height: width < 760 ? 844 : 900 });
    await openApp(page, "/");

    await step("the panel offers Jobs beside Chats", async () => {
      await page.getByRole("button", { name: "Chat", exact: true }).click();
      await sidePanel(page)
        .getByRole("button", { name: "Jobs", exact: true })
        .click();
      await expect(sidePanel(page).getByText("No jobs yet.")).toBeVisible();
      await expectAccessible(page);
    });

    await step(
      "New job opens the form and creating it opens its chat",
      async () => {
        await sidePanel(page).getByRole("button", { name: "New job" }).click();
        const form = sidePanel(page).getByRole("form", { name: "New job" });
        await fillJob(form, digest);
        await form.getByRole("button", { name: "Create job" }).click();
        const bar = sidePanel(page).getByRole("region", { name: "Job" });
        await expect(bar).toContainText("Weekdays at 9:00 AM");
        await bar.getByRole("button", { name: "Run now" }).click();
        await expect(sidePanel(page).getByText(digestReply)).toBeVisible();
      },
    );

    await step(
      "the Jobs view lists the job with its schedule and runs",
      async () => {
        await sidePanel(page)
          .getByRole("button", { name: "Jobs", exact: true })
          .click();
        const row = jobsList(page).getByRole("button", {
          name: /^Morning digest/,
        });
        await expect(row).toContainText("Weekdays at 9:00 AM");
        await expect(row).toContainText(/Next .* at 9:00 AM · Last active/);
        await expectAccessible(page);
        await row.click();
        await expect(sidePanel(page).getByText(digestReply)).toBeVisible();
      },
    );
  });
}

test("quick find offers New job", async ({ page, step }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await openApp(page, "/");

  await step("typing job in quick find offers to make one", async () => {
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByRole("combobox", { name: "Search pages" }).fill("job");
    await page.getByRole("option", { name: /New job/ }).click();
    await expect(
      sidePanel(page).getByRole("form", { name: "New job" }),
    ).toBeVisible();
  });

  await step("going back from the form shows the Jobs view", async () => {
    await sidePanel(page).getByRole("button", { name: "Back" }).click();
    await expect(sidePanel(page).getByText("No jobs yet.")).toBeVisible();
  });
});
