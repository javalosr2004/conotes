import { join } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";
import type { Page } from "@playwright/test";
import { fileSlug, newRunFolder } from "./support/evidence";
import { screenFor, screens } from "./support/screens";
import { startApp } from "./support/startApp";

const usage = "Usage: pnpm look <path> [--width <number>]... [--state <state>]";

const states: Record<string, (page: Page) => Promise<void>> = {
  "sidebar-toggled": async (page) => {
    await page.getByRole("button", { name: "Sidebar", exact: true }).click();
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
  await page.goto(url);
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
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
      });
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
