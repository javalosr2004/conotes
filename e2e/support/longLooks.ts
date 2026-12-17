import type { Page } from "@playwright/test";
import { createJob, openChatPanel, sidePanel } from "./jobSteps";
import { longPage, longReplyEnd } from "./longContent";

export const longJobName =
  "Averyveryverylongjobnamewithoutanyspacesthatkeepsgoingpasttheedgeofthepanel";

async function ask(page: Page, text: string): Promise<void> {
  await openChatPanel(page);
  const composer = sidePanel(page).getByRole("textbox", { name: /^Message/ });
  await composer.fill(text);
  await composer.press("Enter");
}

export async function showLongReply(page: Page): Promise<void> {
  await ask(page, "Show me long content");
  await sidePanel(page).getByText(longReplyEnd).waitFor();
  await sidePanel(page)
    .getByRole("button", { name: `Open ${longPage}` })
    .click();
  await page.waitForURL(new RegExp(longPage));
  await openChatPanel(page);
  await sidePanel(page).getByText(longReplyEnd).waitFor();
}

export async function askLongQuestion(page: Page): Promise<void> {
  await showLongReply(page);
  await ask(page, "Ask me something long");
  await sidePanel(page)
    .getByRole("button", { name: /^Allow/ })
    .waitFor();
}

export async function runLongJob(page: Page): Promise<void> {
  await createJob(page, {
    name: longJobName,
    prompt: "Show me long content in the morning digest.",
    repeat: "Weekdays",
    time: "09:00",
    webhook: true,
  });
  await sidePanel(page).getByRole("button", { name: "Run now" }).click();
  await sidePanel(page).getByText(longReplyEnd).waitFor();
}

export async function overflowsOfPanel(page: Page): Promise<string[]> {
  return sidePanel(page).evaluate((panel) => {
    const edge = panel.getBoundingClientRect();
    const name = (element: Element): string =>
      `${element.tagName.toLowerCase()}.${[...element.classList].join(".")} "${element.textContent.slice(0, 40)}"`;
    const found: string[] = [];
    for (const element of panel.querySelectorAll("*")) {
      const box = element.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      if (element.closest(".visually-hidden") !== null) continue;
      if (element.parentElement?.closest("pre, table") != null) continue;
      if (box.left < edge.left - 1 || box.right > edge.right + 1) {
        found.push(`outside the panel: ${name(element)}`);
      }
      const style = getComputedStyle(element);
      if (
        style.overflowX !== "visible" &&
        style.textOverflow !== "ellipsis" &&
        !element.matches("pre, table, input, textarea") &&
        element.scrollWidth > element.clientWidth + 1
      ) {
        found.push(`cut off or scrolling sideways: ${name(element)}`);
      }
    }
    return found;
  });
}
