import type { Page } from "@playwright/test";
import { ask, narrow, panel } from "./agentStates";
import { caretAtEnd, pasteText } from "./app";
import { openPluginsDialog } from "./teamSteps";
import { launchPage } from "./pluginScenarios";

async function propose(page: Page): Promise<void> {
  await ask(page, "Make me a checklist block");
  await panel(page).getByRole("button", { name: "Install" }).waitFor();
}

export const pluginStates: Record<string, (page: Page) => Promise<void>> = {
  "plugin-proposal": propose,
  "plugin-files": async (page) => {
    await propose(page);
    await panel(page).getByText("Look at the files").click();
    await panel(page).getByText("main.js new").click();
    await panel(page).getByText("function createChecklist").waitFor();
  },
  "plugin-updated-off": async (page) => {
    await propose(page);
    await panel(page).getByRole("button", { name: "Install" }).click();
    await panel(page).getByText("Installed.").waitFor();
    if (narrow(page)) await page.keyboard.press("Escape");
    const dialog = await openPluginsDialog(page);
    await dialog.getByRole("switch", { name: "Checklist" }).click();
    await dialog.getByRole("button", { name: "Done" }).click();
    await ask(page, "Say left instead of done");
    await panel(page).getByRole("button", { name: "Update" }).click();
    await panel(page).getByText("Updated. The plugin is").waitFor();
  },
  "plugin-installed": async (page) => {
    await caretAtEnd(page);
    await page.keyboard.press("Enter");
    await pasteText(page, launchPage.replace("# Launch\n\n", ""));
    await propose(page);
    await panel(page).getByRole("button", { name: "Install" }).click();
    await panel(page).getByText("Installed.").waitFor();
    if (narrow(page)) await page.keyboard.press("Escape");
    await page.getByText("1 of 3 done").waitFor();
    await page.locator(".checklist-due").first().waitFor();
  },
};
