import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FrameLocator, Locator, Page } from "@playwright/test";
import { openApp, treeItem } from "../support/app";
import {
  controlsPlugin,
  installFolder,
  linksPlugin,
  openPagePicker,
  showPanel,
} from "../support/dialogLooks";
import { openPluginsDialog } from "../support/teamSteps";
import { expect, expectAccessible, test } from "../support/test";

const ink = "rgb(236, 236, 236)";
const paper = "rgb(12, 12, 12)";
const line = "rgb(46, 46, 46)";
const accent = "rgb(217, 203, 184)";

async function expectNative(area: Locator | FrameLocator): Promise<void> {
  const save = area.getByRole("button", { name: "Save" });
  const name = area.getByRole("textbox", { name: "Name" });
  for (const control of [save, name, area.getByRole("combobox")]) {
    await expect(control).toHaveCSS("background-color", paper);
    await expect(control).toHaveCSS("border-color", line);
    await expect(control).toHaveCSS("border-radius", "8px");
    await expect(control).toHaveCSS("color", ink);
  }
  for (const name of ["Mulched", "Daily"]) {
    await area.getByLabel(name).check();
    await expect(area.getByLabel(name)).toHaveCSS("background-color", accent);
    const mark = await area
      .getByLabel(name)
      .evaluate((box) => getComputedStyle(box, "::before").width);
    expect(mark).toBe("10px");
  }
  await name.focus();
  await expect(name).toHaveCSS("border-color", ink);
  await expect(name).toHaveCSS("outline-width", "1px");
}

async function loudPlugin(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "conotes-e2e-loud-"));
  const source = await readFile(join(controlsPlugin, "main.js"), "utf8");
  await writeFile(
    join(folder, "main.js"),
    source
      .replace('"Controls"', '"Loud"')
      .replace('["bed"]', '["loud"]')
      .replace(
        "element.innerHTML = markup;",
        'element.className = "loud-root"; element.innerHTML = markup;',
      ),
  );
  await writeFile(
    join(folder, "manifest.json"),
    JSON.stringify({
      id: "loud",
      name: "Loud",
      version: "1.0.0",
      apiVersion: 1,
      styles: "styles.css",
    }),
  );
  await writeFile(
    join(folder, "styles.css"),
    `@keyframes loud { to { opacity: 0.9 } }
@media (min-width: 1px) { input { border-radius: 1px } }
body, .shell, h2 { letter-spacing: 3px }
button { color: rgb(1, 2, 3); background: rgb(4, 5, 6); animation: loud 1s infinite }
button:hover { background: rgb(7, 8, 9) }
@font-face { font-family: Loud; src: local("Arial") }
.loud-root { color: rgb(9, 8, 7); font-family: Loud }
`,
  );
  return folder;
}

const button = (area: Page | Locator, name: string): Locator =>
  area.getByRole("button", { name, exact: true });

test.describe("bare controls", () => {
  test.use({ fixture: "controls" });

  test("look native in a plugin and a mini app, and a plugin's own rules stay in it", async ({
    page,
    app,
    step,
  }) => {
    await writeFile(
      join(app.folder, "own.html"),
      "<style>button{color:rgb(1, 2, 3);border-radius:0}</style><button>Own</button>",
    );
    await writeFile(join(app.folder, "Own.md"), "![Own](own.html)\n");
    await openApp(page, "/Controls");

    await step("a mini app", async () => {
      const app = page.frameLocator('iframe[title="Controls"]');
      const save = app.getByRole("button", { name: "Save" });
      for (const control of [
        save,
        app.getByRole("textbox", { name: "Name" }),
      ]) {
        await expect(control).toHaveCSS("background-color", paper);
        await expect(control).toHaveCSS("border-color", line);
        await expect(control).toHaveCSS("border-radius", "6px");
        await expect(control).toHaveCSS("border-width", "2px");
      }
      await expect(app.getByLabel("Mulched")).toHaveCSS("accent-color", accent);
      await expect(save).toHaveCSS("padding", "1px 6px");
      await expect(save).toHaveCSS("min-height", "0px");
      await expect(app.getByLabel("Rows")).toHaveCSS("appearance", "auto");
      await expect(app.getByText("Planted")).toHaveCSS("display", "inline");
      await expect(app.getByRole("link")).not.toHaveCSS("color", ink);
    });

    await step("a plugin's panel and block", async () => {
      await installFolder(page, controlsPlugin);
      await showPanel(page, "Controls");
      await expectNative(page.locator(".side-body [data-plugin=controls]"));
      await expectNative(page.locator(".drawing [data-plugin=controls]"));
      await expectAccessible(page);
    });

    await step("a drop-down list opens in the app's style", async () => {
      const crop = page
        .locator(".side-body [data-plugin=controls]")
        .getByRole("combobox", { name: "Crop" });
      await crop.click();
      const beans = crop.getByRole("option", { name: "Beans" });
      await expect(beans).toHaveCSS("border-radius", "6px");
      await beans.hover();
      await expect(beans).toBeVisible();
    });

    await step("choosing from it", async () => {
      const crop = page
        .locator(".side-body [data-plugin=controls]")
        .getByRole("combobox", { name: "Crop" });
      await crop.getByRole("option", { name: "Beans" }).click();
      await expect(crop).toHaveValue("Beans");
    });

    await step("a plugin that styles bare elements", async () => {
      const folder = await loudPlugin();
      try {
        await installFolder(page, folder);
      } finally {
        await rm(folder, { recursive: true, force: true });
      }
      await showPanel(page, "Loud");
      const loud = page.locator(".side-body [data-plugin=loud]");
      const save = button(loud, "Save");
      await expect(save).toHaveCSS("color", "rgb(1, 2, 3)");
      await expect(save).toHaveCSS("background-color", "rgb(4, 5, 6)");
      await expect(save).toHaveCSS("animation-name", "loud");
      await expect(save).toHaveCSS("border-color", line);
      expect(
        await save.evaluate((button) => button.getAnimations().length),
      ).toBeGreaterThan(0);
      await expect(loud.locator(".loud-root")).toHaveCSS(
        "color",
        "rgb(9, 8, 7)",
      );
      expect(
        await page.evaluate(() =>
          [...document.fonts].some((font) => font.family === "Loud"),
        ),
      ).toBe(true);
      await save.hover();
      await expect(save).toHaveCSS("background-color", "rgb(7, 8, 9)");
      const name = loud.getByRole("textbox", { name: "Name" });
      await expect(name).toHaveCSS("border-radius", "1px");
      await expect(button(page, "Trash")).toHaveCSS("animation-name", "none");
      await expect(page.locator("body")).toHaveCSS("letter-spacing", "normal");
      const other = page.locator(".drawing [data-plugin=controls]");
      await expect(button(other, "Save")).toHaveCSS("color", ink);
    });

    await step("a mini app that styles its own button", async () => {
      await treeItem(page, "Own").click();
      const own = page
        .frameLocator('iframe[title="Own"]')
        .getByRole("button", { name: "Own" });
      await expect(own).toHaveCSS("color", "rgb(1, 2, 3)");
      await expect(own).toHaveCSS("border-radius", "0px");
      await expect(own).toHaveCSS("background-color", paper);
    });
  });
});

test("a plugin's dialog outside its panel keeps the native look", async ({
  page,
}) => {
  await openApp(page, "/Garden");
  await installFolder(page, linksPlugin);
  const picker = await openPagePicker(page);
  await expect(picker).toHaveCSS("border-radius", "12px");
  await expect(picker).toHaveCSS("padding", "0px");
  await expect(picker.getByRole("searchbox")).toHaveCSS(
    "background-color",
    paper,
  );
  await expectAccessible(page);
});

test("plugin settings keep what was typed until the plugin is turned off", async ({
  page,
}) => {
  await openApp(page, "/Garden");
  await installFolder(page, controlsPlugin);
  const dialog = await openPluginsDialog(page);
  const summary = dialog.getByText("Settings", { exact: true });
  const name = dialog.locator('input[placeholder="South bed"]');
  await expect(name).toHaveCount(0);
  await summary.click();
  await name.fill("North bed");
  await summary.click();
  await expect(name).toBeHidden();
  await summary.click();
  await expect(name).toHaveValue("North bed");
  await summary.click();
  const power = dialog.getByRole("switch", { name: "Controls" });
  await power.click();
  await expect(summary).toHaveCount(0);
  await power.click();
  await expect(summary).toBeVisible();
  await expect(name).toHaveCount(0);
  await summary.click();
  await expect(name).toHaveValue("");
});

test("controls stay readable in forced colors", async ({ page, step }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await openApp(page, "/Garden");
  await installFolder(page, controlsPlugin);
  const dialog = await openPluginsDialog(page);
  await expect(dialog.getByRole("switch")).toHaveCSS("appearance", "auto");
  await dialog.getByText("Settings", { exact: true }).click();
  await step("settings in forced colors", async () => {
    await dialog.getByLabel("Sun").scrollIntoViewIfNeeded();
    await expect(dialog.getByLabel("Sun")).toHaveCSS("appearance", "auto");
    await expect(dialog.getByLabel("Mulched")).toHaveCSS("appearance", "auto");
  });
});
