import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { editor, openApp, treeItem } from "../support/app";
import { launchPage } from "../support/pluginScenarios";
import { openPluginsDialog, switcher } from "../support/teamSteps";
import { expect, expectAccessible, test } from "../support/test";

test.use({ fixture: "agents" });

function chat(page: Page): Locator {
  return page.locator(".side-panel, .side-sheet");
}

async function ask(page: Page, text: string): Promise<void> {
  const toggle = page.getByRole("button", { name: "Chat", exact: true });
  if ((await toggle.getAttribute("aria-expanded")) !== "true") {
    await toggle.click();
  }
  const composer = chat(page).getByRole("textbox", { name: /^Message/ });
  await composer.fill(text);
  await composer.press("Enter");
}

function card(page: Page, name: string | RegExp): Locator {
  return chat(page).getByRole("region", { name }).last();
}

test("an agent makes a plugin, the person installs it in the chat, and its block and chips edit the page", async ({
  page,
  app,
  step,
}) => {
  test.slow();
  const file = join(app.folder, "Launch.md");
  const onDisk = (): Promise<string> => readFile(file, "utf8");
  await writeFile(file, launchPage);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page);
  await treeItem(page, "Launch").click();
  await expect(editor(page).locator(".code-block")).toBeVisible();

  await step("the card shows what the plugin is and its files", async () => {
    await ask(page, "Make me a checklist block");
    const proposal = card(page, "Fake agent made the plugin Checklist");
    await expect(proposal.getByText("Block checklist: Boxes")).toBeVisible();
    await expect(
      proposal.getByText(/can read and change everything you can/),
    ).toBeVisible();
    await proposal.getByText("Look at the files").click();
    await proposal.getByText("main.js new").click();
    await expect(proposal.getByText("function createChecklist")).toBeVisible();
    await expect(editor(page).locator(".checklist")).toHaveCount(0);
    await expectAccessible(page);
  });

  const block = editor(page).locator(".checklist");
  const agenda = block.getByRole("checkbox", { name: "Send the agenda" });
  const room = block.getByRole("checkbox", { name: "Book the room" });
  await step("after Install it draws without a reload", async () => {
    await card(page, /Checklist/)
      .getByRole("button", { name: "Install", exact: true })
      .click();
    await expect(card(page, /Checklist/).getByText("Installed.")).toBeVisible();
    await expect(block.getByText("1 of 3 done")).toBeVisible();
    await expect(agenda).toBeChecked();
    await expect(editor(page).locator(".checklist-due")).toHaveCount(2);
    await expect(
      editor(page).locator("code", { hasText: "due:2026-10-01" }),
    ).toBeVisible();
    await expect(chat(page).getByText("That is the plugin.")).toBeVisible();
    await expectAccessible(page);
  });

  await step(
    "a tick with the mouse and the keyboard changes the file",
    async () => {
      await room.click();
      await expect(block.getByText("2 of 3 done")).toBeVisible();
      await expect.poll(onDisk).toContain("[x] Book the room\n[x] Send");
      await expect(editor(page).locator(".is-editing")).toHaveCount(0);
      await expect(room).toBeFocused();
      await page.keyboard.press("Space");
      await expect.poll(onDisk).toContain("[ ] Book the room\n[x] Send");
      await page.keyboard.press("ControlOrMeta+z");
      await expect(room).toBeChecked();
      await expect.poll(onDisk).toContain("[x] Book the room\n[x] Send");
    },
  );

  await step("a chip ticks in place and keeps the focus", async () => {
    const due = editor(page).getByRole("checkbox", { name: /^(Due|Overdue) / });
    await due.focus();
    await page.keyboard.press("Space");
    await expect.poll(onDisk).toContain("**done:2026-10-01**");
    await expect(
      editor(page).getByRole("checkbox", { name: "Done Oct 1, 2026" }),
    ).toBeFocused();
  });

  await step("a click on a chip's words opens its text", async () => {
    await editor(page)
      .getByText("Done Sep 20, 2026")
      .click({
        position: { x: 60, y: 8 },
      });
    await expect(editor(page).getByText("done:2026-09-20")).toBeVisible();
    await page.keyboard.press("Backspace");
    await page.keyboard.type("1");
    await page.keyboard.press("End");
    await expect(editor(page).getByText("Done Sep 21, 2026")).toBeVisible();
    await expect.poll(onDisk).toContain("done:2026-09-21.");
  });

  await step("a copy of a chip is its plain text", async () => {
    const copied = await editor(page).evaluate((element) => {
      const range = document.createRange();
      const paragraph = element.querySelector("p");
      if (paragraph === null) throw new Error("No paragraph");
      range.selectNodeContents(paragraph);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      document.dispatchEvent(new Event("selectionchange"));
      const data = new DataTransfer();
      element.dispatchEvent(
        new ClipboardEvent("copy", {
          clipboardData: data,
          bubbles: true,
          cancelable: true,
        }),
      );
      return data.getData("text/plain");
    });
    expect(copied).toContain("done:2026-10-01");
    expect(copied).not.toContain("Oct 1");
  });

  await step(
    "an update asks again on a phone and changes nothing when dismissed",
    async () => {
      await page.setViewportSize({ width: 390, height: 800 });
      await ask(page, "Say left instead of done");
      const update = card(
        page,
        "Fake agent made an update for the plugin Checklist",
      );
      await expect(update.getByText("1.0.0 → 1.1.0")).toBeVisible();
      await update.getByText("Look at the files").click();
      await expect(update.getByText("styles.css unchanged")).toBeVisible();
      await expectAccessible(page);
      await update.getByRole("button", { name: "Dismiss" }).click();
      await expect(update.getByText(/Nothing was installed/)).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(block.getByText("2 of 3 done")).toBeVisible();
    },
  );

  await step("the same update installs when accepted", async () => {
    await ask(page, "Say left instead of done");
    await card(page, /update for the plugin Checklist/)
      .getByRole("button", { name: "Update", exact: true })
      .click();
    await expect(
      card(page, /update for the plugin Checklist/).getByText("Installed."),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(block.getByText("1 left")).toBeVisible();
    await expectAccessible(page);
  });

  const turn = async (name: "On" | "Off"): Promise<void> => {
    const dialog = await openPluginsDialog(page);
    await dialog.getByRole("switch", { name: "Checklist" }).click();
    await expect(dialog.getByText(name, { exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "Done" }).click();
  };
  await step("an update leaves a plugin that is off turned off", async () => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(switcher(page)).toBeVisible();
    await turn("Off");
    await expect(block).toHaveCount(0);
    await ask(page, "Say left instead of done");
    const update = card(page, /update for the plugin Checklist/);
    await update.getByRole("button", { name: "Update", exact: true }).click();
    await expect(update.getByText(/turned off in Plugins/)).toBeVisible();
    await expect(block).toHaveCount(0);
    await turn("On");
    await expect(block.getByText("1 left")).toBeVisible();
    await page.setViewportSize({ width: 390, height: 800 });
  });

  await step("an update that cannot start says why", async () => {
    await ask(page, "Break the checklist");
    const broken = card(page, /update for the plugin Checklist/);
    await broken.getByRole("button", { name: "Update", exact: true }).click();
    await expect(broken.getByRole("alert")).toContainText("no list");
    await page.keyboard.press("Escape");
    await expect(editor(page).locator(".code-block")).toBeVisible();
    await expect(editor(page)).toContainText("done:2026-10-01");
  });
});
