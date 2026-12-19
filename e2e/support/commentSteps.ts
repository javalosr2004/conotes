import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { selectText } from "./app";

export function thread(page: Page): Locator {
  return page.locator(".comment-card");
}

export async function commentMentioning(
  page: Page,
  agent: string,
  text: string,
): Promise<void> {
  await selectText(page, "Ship the editor.");
  await page.getByRole("button", { name: "Comment", exact: true }).click();
  const field = page.getByRole("textbox", { name: "Comment" });
  await field.pressSequentially(`@${agent.slice(0, 4)}`);
  const picker = page.getByRole("listbox", { name: "Mention" });
  await expect(picker.getByRole("option").first()).toContainText(agent);
  await field.press("Enter");
  await expect(field).toHaveValue(`@${agent} `);
  await field.pressSequentially(text);
  await field.press("ControlOrMeta+Enter");
}
