import { chmod, mkdir, writeFile } from "node:fs/promises";
import { delimiter, dirname, join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { openApp } from "../support/app";
import { expect, expectAccessible, test } from "../support/test";

test.use({
  fixture: "agents",
  agents: "to set up",
  permissions: ["clipboard-read", "clipboard-write"],
});

function chat(page: Page): Locator {
  return page.locator(".side-panel, .side-sheet");
}

function computers(page: Page): Locator {
  return page.getByRole("dialog", { name: "Computers" });
}

function row(page: Page, name: string): Locator {
  return computers(page)
    .getByRole("listitem")
    .filter({ has: page.getByText(name, { exact: true }) });
}

async function openChat(page: Page): Promise<void> {
  const toggle = page.getByRole("button", { name: "Chat", exact: true });
  if ((await toggle.getAttribute("aria-expanded")) !== "true") {
    await toggle.click();
  }
}

async function program(root: string, name: string): Promise<string> {
  const path = join(root, "bin", name);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, "#!/bin/sh\n");
  await chmod(path, 0o755);
  return path;
}

for (const width of [390, 1440]) {
  test(`at ${String(width)} px a person with no agent installs one, signs in from a terminal and starts`, async ({
    page,
    app,
    step,
  }) => {
    const root = dirname(app.folder);
    await page.setViewportSize({ width, height: 860 });
    await openApp(page, "/Roadmap");
    await openChat(page);

    await step("the chat says there is no agent yet", async () => {
      await expect(chat(page)).toContainText("No agent on this computer yet");
      await expectAccessible(page);
    });

    await step(
      "setting one up shows how to install the main agents",
      async () => {
        await chat(page).getByRole("button", { name: "Set one up" }).click();
        const claude = row(page, "Claude Code");
        await expect(claude).toContainText("Not installed");
        await expect(
          claude.getByRole("textbox", {
            name: "Command to install Claude Code",
          }),
        ).toHaveValue("curl -fsSL https://claude.ai/install.sh | bash");
        await expect(
          claude.getByRole("link", {
            name: "Other ways to install Claude Code",
          }),
        ).toHaveAttribute("href", "https://code.claude.com/docs/en/setup");
        await expect(
          claude.getByRole("switch", { name: "Use Claude Code" }),
        ).toBeDisabled();
        await expect(
          computers(page).getByText("Other agents", { exact: false }),
        ).toBeVisible();
        await expect(row(page, "Gemini")).toBeHidden();
        await claude.getByRole("button", { name: "Copy" }).click();
        await expect(claude.getByText("Copied")).toBeVisible();
        expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
          "curl -fsSL https://claude.ai/install.sh | bash",
        );
        await expectAccessible(page);
      },
    );

    await step(
      "after installing, Check again finds it and asks for a terminal sign-in",
      async () => {
        await program(root, "claude");
        await computers(page)
          .getByRole("button", { name: "Check again" })
          .click();
        const claude = row(page, "Claude Code");
        await expect(claude).toContainText("Needs sign-in");
        await expect(
          claude.getByRole("textbox", {
            name: "Command to sign in to Claude Code",
          }),
        ).toHaveValue("claude auth login");
        await expectAccessible(page);
      },
    );

    await step("I've signed in makes it ready", async () => {
      await writeFile(join(root, "claude-signed-in"), "ok");
      await row(page, "Claude Code")
        .getByRole("button", { name: "I've signed in" })
        .click();
      await expect(row(page, "Claude Code")).toContainText("Ready");
      await expect(
        row(page, "Claude Code").getByRole("switch", {
          name: "Use Claude Code",
        }),
      ).toBeChecked();
    });

    await step("a failed install leaves its switch off", async () => {
      await program(root, "codex");
      const stubs = join(root, "stubs");
      await mkdir(stubs, { recursive: true });
      await writeFile(
        join(stubs, "npm"),
        "#!/bin/sh\necho 'npm error 404 Not Found' >&2\nexit 1\n",
      );
      await chmod(join(stubs, "npm"), 0o755);
      const path = process.env.PATH;
      process.env.PATH = `${stubs}${delimiter}${path ?? ""}`;
      try {
        await computers(page)
          .getByRole("button", { name: "Check again" })
          .click();
        const codex = row(page, "Codex");
        await codex.getByRole("button", { name: "Install" }).click();
        await expect(codex).toContainText("Failed");
      } finally {
        process.env.PATH = path;
      }
      const codex = row(page, "Codex");
      await expect(
        codex.getByRole("button", { name: "Try again" }),
      ).toBeVisible();
      const use = codex.getByRole("switch", { name: "Use Codex" });
      await expect(use).not.toBeChecked();
      await expect(use).toBeDisabled();
      await expectAccessible(page);
    });

    await step("the chat is ready to start", async () => {
      await page.keyboard.press("Escape");
      await openChat(page);
      await expect(chat(page)).toContainText("What should we work on?");
    });
  });
}
