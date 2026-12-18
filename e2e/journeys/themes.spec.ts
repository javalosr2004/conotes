import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { editor, openApp } from "../support/app";
import { test, expect } from "../support/test";

async function picker(page: Page): Promise<void> {
  const menu = page.getByRole("button", { name: /Switch workspace/ });
  if (!(await menu.isVisible()))
    await page.getByRole("button", { name: "Sidebar", exact: true }).click();
  await menu.press("Enter");
  await page.getByRole("menu", { name: "Workspaces" }).press("End");
  await page.getByRole("menuitem", { name: "Theme…" }).press("Enter");
}

test("light persists and Match system follows the browser on a phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "light" });
  await openApp(page, "/Welcome");
  const root = page.locator("html");
  await expect(root).toHaveCSS("color-scheme", "dark");
  await picker(page);
  await page.getByRole("radio", { name: "Light" }).check();
  await page.reload();
  await expect(root).toHaveCSS("color-scheme", "light");
  await expect(editor(page)).toBeVisible();
  await picker(page);
  await page.getByRole("radio", { name: "Match system" }).check();
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(root).toHaveCSS("color-scheme", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(root).toHaveCSS("color-scheme", "light");
});

test("drawings and a running mini app follow changes without losing a draft", async ({
  page,
  app,
}) => {
  await page.setViewportSize({ width: 1440, height: 1100 });
  const chart = {
    mark: "line",
    data: {
      values: [
        { x: 1, y: 2 },
        { x: 2, y: 4 },
      ],
    },
    encoding: { x: { field: "x" }, y: { field: "y" } },
  };
  await writeFile(
    join(app.folder, "draft.html"),
    '<style>:root{color-scheme:dark;--accent:rgb(1, 2, 3)}body{background:var(--paper);color:var(--accent)}</style><input aria-label="Draft">',
  );
  await writeFile(
    join(app.folder, "Colors.md"),
    [
      "![Draft](draft.html)",
      "",
      "```chart",
      JSON.stringify(chart),
      "```",
      "",
      "```mermaid",
      "flowchart LR",
      "A --> B",
      "```",
      "",
      "```math",
      "x^2",
      "```",
      "",
    ].join("\n"),
  );
  await openApp(page, "/Colors");
  const frame = page.frameLocator('iframe[title="Draft"]');
  const input = frame.getByLabel("Draft");
  await input.fill("keep me");
  const line = editor(page).locator(".chart-line").first();
  const box = editor(page).locator(".svg-canvas .node rect").first();
  const math = editor(page).locator(".katex-display");
  await expect(math).toBeVisible();
  await expect(box).toBeVisible();
  const stroke = await line.evaluate((node) => getComputedStyle(node).stroke);
  const fill = await box.evaluate((node) => getComputedStyle(node).fill);
  await picker(page);
  await page.getByRole("radio", { name: "Light" }).check();
  await expect(line).not.toHaveCSS("stroke", stroke);
  await expect(box).not.toHaveCSS("fill", fill);
  await expect(math).toHaveCSS("color", "rgb(41, 39, 32)");
  await expect(frame.locator("html")).toHaveCSS("color-scheme", "light");
  const upload = (tokens: Record<string, string>) =>
    page.getByLabel(/Import a custom theme/).setInputFiles({
      name: "paper.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({ name: "Paper", base: "light", tokens }),
      ),
    });
  await upload({ "--paper": "#fbfaf7", "--sans": "Georgia, serif" });
  await expect(frame.locator("body")).toHaveCSS(
    "background-color",
    "rgb(251, 250, 247)",
  );
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
    "content",
    "#fbfaf7",
  );
  await expect(frame.locator("body")).toHaveCSS("color", "rgb(1, 2, 3)");
  await upload({ "--ink": "url(evil)" });
  await expect(page.getByRole("alert")).toContainText("--ink");
  await expect(page.getByRole("radio", { name: "Paper" })).toBeChecked();
  await expect(input).toHaveValue("keep me");
  await page.reload();
  await expect(page.locator("html")).toHaveCSS(
    "background-color",
    "rgb(251, 250, 247)",
  );
  await expect(editor(page)).toBeVisible();
  await picker(page);
  await page.getByRole("button", { name: "Remove custom theme" }).click();
  await expect(page.getByRole("radio", { name: "Light" })).toBeChecked();
});
