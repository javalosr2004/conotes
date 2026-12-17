import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { openApp } from "../support/app";
import { issueReply } from "../support/fakeAgent";
import {
  callWebhook,
  createJob,
  sidePanel,
  startNewJob,
  fillJob,
  webhookAddress,
} from "../support/jobSteps";
import { expect, expectAccessible, test } from "../support/test";

test.use({ fixture: "agents", timezoneId: "Europe/Berlin" });

function runs(page: Page): Locator {
  return sidePanel(page).locator(".job-run");
}

test("a webhook starts its job, the payload reaches the agent as data, and a new address retires the old one", async ({
  page,
  app,
  step,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/Roadmap");

  await step(
    "a schedule that cannot be parsed is caught before saving",
    async () => {
      const form = await startNewJob(page);
      await fillJob(form, {
        name: "Triage",
        prompt: "File what comes in.",
        repeat: "Custom (cron)",
      });
      await expect(form.getByLabel("Time zone")).toHaveValue("Europe/Berlin");
      await form.getByLabel("Cron schedule").fill("0 25 * * *");
      await expect(form.getByRole("alert")).toHaveText(
        "The hour must be 0 to 23",
      );
      await expect(
        form.getByRole("button", { name: "Create job" }),
      ).toBeDisabled();
      await expectAccessible(page);
      await form.getByRole("button", { name: "Cancel" }).click();
    },
  );

  let address = "";
  await step(
    "a job that runs only by webhook gets a private address",
    async () => {
      const bar = await createJob(page, {
        name: "Triage",
        prompt: "File each report on the Roadmap page.",
        webhook: true,
      });
      await expect(bar).toContainText("Runs when you start it");
      address = await webhookAddress(page);
      expect(address).toMatch(/\/hooks\/[0-9a-f-]+\/[0-9a-f-]+\/[\w-]+$/);
      const file = await readFile(
        join(app.folder, ".conotes/jobs/Triage.md"),
        "utf8",
      );
      expect(file).toContain("File each report on the Roadmap page.");
      expect(file).not.toContain(address.split("/").at(-1) ?? "");
      await expectAccessible(page);
    },
  );

  await step("calling it starts a run that shows the payload", async () => {
    expect(await callWebhook(address, "Issue 42: export is broken")).toBe(202);
    const run = runs(page).last();
    await expect(run).toContainText("Triage called by its webhook");
    await expect(sidePanel(page).getByText(issueReply)).toBeVisible();
    await run.getByText(/^Payload · /).click();
    await expect(run.locator("pre")).toHaveText("Issue 42: export is broken");
  });

  await step("a new address retires the old one", async () => {
    await sidePanel(page).getByRole("button", { name: "New address" }).click();
    await expect.poll(() => webhookAddress(page)).not.toBe(address);
    expect(await callWebhook(address, "Issue 43")).toBe(404);
    const fresh = await webhookAddress(page);
    await sidePanel(page).getByRole("button", { name: "Turn off" }).click();
    await expect(sidePanel(page).getByText("Webhook on")).toHaveCount(0);
    expect(await callWebhook(fresh, "Issue 44")).toBe(404);
    await expect(runs(page)).toHaveCount(1);
  });

  await step("the chat list marks the job's chat", async () => {
    await sidePanel(page).getByRole("button", { name: "All chats" }).click();
    const row = sidePanel(page).getByRole("button", { name: /^Triage/ });
    await expect(row).toContainText("Runs when started");
    await expectAccessible(page);
  });
});
