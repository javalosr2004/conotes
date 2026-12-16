import { join } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";
import type { Page } from "@playwright/test";
import { fileSlug, newRunFolder } from "./support/evidence";
import { screenFor, screens } from "./support/screens";
import { startApp } from "./support/startApp";
import { startFakeServer } from "./support/fakeServer";
import { fakeTimes } from "./support/fakeWorkspace";
import { fixtureFolder } from "./support/test";

const usage = "Usage: pnpm look <path> [--width <number>]... [--state <state>]";

async function selectFirstWords(page: Page): Promise<void> {
  const paragraph = page.locator(".page-view:not([hidden]) .prose p").first();
  const box = await paragraph.boundingBox();
  if (box === null) return;
  await page.mouse.move(box.x + 1, box.y + 6);
  await page.mouse.down();
  await page.mouse.move(box.x + Math.min(160, box.width), box.y + 6, {
    steps: 4,
  });
  await page.mouse.up();
}

async function showSidebar(page: Page): Promise<void> {
  const toggle = page.getByRole("button", { name: "Sidebar", exact: true });
  if ((await toggle.getAttribute("aria-expanded")) === "false") {
    await toggle.click();
  }
}

const states: Record<string, (page: Page) => Promise<void>> = {
  "sidebar-toggled": async (page) => {
    await page.getByRole("button", { name: "Sidebar", exact: true }).click();
  },
  find: async (page) => {
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByRole("combobox", { name: "Search pages" }).fill("tomato");
    await page.getByText(/\d pages?$/).waitFor();
  },
  menu: async (page) => {
    await showSidebar(page);
    await page
      .getByRole("treeitem", { name: "Garden" })
      .click({ button: "right" });
    await page.getByRole("menu").waitFor();
  },
  history: async (page) => {
    await page.getByRole("button", { name: "Version history" }).click();
    await page
      .getByRole("region", { name: "Preview" })
      .locator(".prose")
      .waitFor();
  },
  selection: async (page) => {
    await selectFirstWords(page);
    await page.getByRole("toolbar", { name: "Selection" }).waitFor();
  },
  slash: async (page) => {
    const editor = page.locator(".page-view:not([hidden]) .prose");
    await editor.click();
    await editor.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      range.collapse(false);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
    });
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await page.keyboard.type("/");
    await page.getByRole("listbox", { name: "Insert block" }).waitFor();
  },
  trash: async (page) => {
    await showSidebar(page);
    await page.getByRole("button", { name: "Trash", exact: true }).click();
    await page.getByRole("dialog", { name: "Trash" }).waitFor();
  },
};

function readArgs(args: string[]): {
  path: string;
  widths: number[];
  stateName: string | null;
} {
  const { positionals, values } = parseArgs({
    args: args.filter((arg) => arg !== "--"),
    allowPositionals: true,
    options: {
      width: { type: "string", multiple: true },
      state: { type: "string" },
    },
  });
  const path = positionals[0] ?? "/";
  const widths = values.width?.map(Number) ?? screens.map((s) => s.width);
  const stateName = values.state ?? null;
  if (!path.startsWith("/"))
    throw new Error(`${usage}\nThe path starts with /`);
  if (widths.some((width) => !Number.isInteger(width) || width < 200)) {
    throw new Error(`${usage}\nA width is a whole number of at least 200`);
  }
  if (stateName !== null && !(stateName in states)) {
    throw new Error(
      `${usage}\nKnown states: ${Object.keys(states).join(", ")}`,
    );
  }
  return { path, widths, stateName };
}

async function capture(
  page: Page,
  url: string,
  stateName: string | null,
): Promise<void> {
  await page.clock.setFixedTime(new Date(fakeTimes.now));
  await page.goto(url);
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await page.locator(".prose").first().waitFor();
  const applyState = stateName === null ? undefined : states[stateName];
  if (applyState) await applyState(page);
}

async function look(args: string[]): Promise<void> {
  const { path, widths, stateName } = readArgs(args);
  const folder = newRunFolder("look");
  const app = await startApp("notebook");
  const browser = await chromium.launch();
  try {
    for (const width of widths) {
      const page = await browser.newPage({
        viewport: screenFor(width),
        colorScheme: "dark",
        deviceScaleFactor: 2,
        locale: "en-US",
        timezoneId: "UTC",
      });
      await startFakeServer(page, fixtureFolder("notebook"));
      page.on("console", (message) => {
        if (message.type() === "error") {
          console.error(`console error at ${width}: ${message.text()}`);
        }
      });
      await capture(page, app.url + path, stateName);
      const name = [fileSlug(path), width, stateName].filter(Boolean);
      const file = join(folder, `${name.join("-")}.png`);
      await page.screenshot({ path: file, animations: "disabled" });
      await page.close();
      console.log(file);
    }
  } finally {
    await browser.close();
    await app.close();
  }
}

look(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
