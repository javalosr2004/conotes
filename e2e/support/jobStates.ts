import type { Page } from "@playwright/test";
import {
  callWebhook,
  createJob,
  fillJob,
  sidePanel,
  startNewJob,
  webhookAddress,
} from "./jobSteps";
import { digestReply } from "./fakeAgent";

const digest = {
  name: "Morning digest",
  prompt: "Write the morning digest from yesterday's changes.",
  repeat: "Weekdays",
  time: "09:00",
  webhook: true,
};

export const jobStates: Record<string, (page: Page) => Promise<void>> = {
  "job-form": async (page) => {
    const form = await startNewJob(page);
    await fillJob(form, digest);
  },
  "job-chat": async (page) => {
    await createJob(page, digest);
    await sidePanel(page).getByRole("button", { name: "Run now" }).click();
    await sidePanel(page).getByText(digestReply).waitFor();
  },
  "job-webhook-run": async (page) => {
    await createJob(page, {
      name: "Triage",
      prompt: "File each report on the Roadmap page.",
      webhook: true,
    });
    const address = await webhookAddress(page);
    await sidePanel(page).locator(".job-webhook summary").click();
    await callWebhook(
      address,
      JSON.stringify(
        { title: "Issue 42: export is broken", labels: ["bug"] },
        null,
        2,
      ),
    );
    await sidePanel(page).getByText("Filed issue 42").waitFor();
    await sidePanel(page)
      .getByText(/^Payload · /)
      .click();
  },
  jobs: async (page) => {
    await createJob(page, digest);
    await sidePanel(page).getByRole("button", { name: "Run now" }).click();
    await sidePanel(page).getByText(digestReply).waitFor();
    await sidePanel(page)
      .getByRole("button", { name: "Jobs", exact: true })
      .click();
    await sidePanel(page).getByRole("list", { name: "Jobs" }).waitFor();
  },
  "job-list": async (page) => {
    await createJob(page, digest);
    await sidePanel(page).getByRole("button", { name: "All chats" }).click();
    await sidePanel(page).getByRole("list", { name: "Chats" }).waitFor();
  },
};
