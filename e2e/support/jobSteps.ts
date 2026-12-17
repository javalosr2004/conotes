import type { Locator, Page } from "@playwright/test";

export interface NewJob {
  name: string;
  prompt: string;
  repeat?: string;
  time?: string;
  webhook?: boolean;
}

export function sidePanel(page: Page): Locator {
  return page.locator(".side-panel, .side-sheet");
}

export function chatText(page: Page, text: string): Locator {
  return sidePanel(page)
    .getByText(text)
    .and(page.locator(':not([role="status"])'));
}

export async function openChatPanel(page: Page): Promise<void> {
  const toggle = page.getByRole("button", { name: "Chat", exact: true });
  if ((await toggle.getAttribute("aria-expanded")) !== "true") {
    await toggle.click();
  }
}

export async function startNewJob(page: Page): Promise<Locator> {
  await openChatPanel(page);
  const panel = sidePanel(page);
  await panel.getByRole("button", { name: "Jobs", exact: true }).click();
  await panel.getByRole("button", { name: "New job" }).click();
  const form = panel.getByRole("form", { name: "New job" });
  await form.waitFor();
  return form;
}

export async function fillJob(form: Locator, job: NewJob): Promise<void> {
  await form.getByLabel("Name").fill(job.name);
  await form.getByLabel("Instructions").fill(job.prompt);
  if (job.repeat !== undefined) {
    await form
      .getByRole("combobox", { name: "Repeats" })
      .selectOption({ label: job.repeat });
  }
  if (job.time !== undefined)
    await form
      .getByRole("textbox", { name: "Time", exact: true })
      .fill(job.time);
  if (job.webhook === true) {
    await form
      .getByRole("checkbox", { name: /Also start from a webhook/ })
      .check();
  }
}

export async function createJob(page: Page, job: NewJob): Promise<Locator> {
  const form = await startNewJob(page);
  await fillJob(form, job);
  await form.getByRole("button", { name: "Create job" }).click();
  const bar = sidePanel(page).getByRole("region", { name: "Job" });
  await bar.waitFor();
  return bar;
}

export async function webhookAddress(page: Page): Promise<string> {
  const bar = sidePanel(page).getByRole("region", { name: "Job" });
  const details = bar.locator("details");
  if ((await details.getAttribute("open")) === null) {
    await bar.getByText("Webhook on").click();
  }
  return bar.getByLabel("Webhook address").inputValue();
}

export async function callWebhook(
  address: string,
  payload: string,
): Promise<number> {
  const response = await fetch(address, {
    method: "POST",
    headers: { "content-type": "text/plain" },
    body: payload,
  });
  return response.status;
}
