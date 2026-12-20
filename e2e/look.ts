import { join } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";
import type { Browser, Page } from "@playwright/test";
import { agentStates } from "./support/agentStates";
import { linkFromReadingList } from "./support/app";
import { jobStates } from "./support/jobStates";
import { wikiNotes, wikiPicker } from "./support/wikiLooks";
import { mentionLooks } from "./support/mentionLooks";
import {
  askLongQuestion,
  runLongJob,
  showLongReply,
} from "./support/longLooks";
import { pluginStates } from "./support/pluginStates";
import { dialogLooks } from "./support/dialogLooks";
import { fileSlug, newRunFolder } from "./support/evidence";
import { screenFor, screens } from "./support/screens";
import { signInStates } from "./support/signInStates";
import AxeBuilder from "@axe-core/playwright";
import { homeLooks, lookAtHome } from "./support/homeLooks";
import { startApp } from "./support/startApp";
import { startTeam } from "./support/startTeam";
import { openContextPage, teamLooks } from "./support/teamLooks";
import { now } from "./support/times";

const usage =
  "Usage: pnpm look <path> [--width <number>]... [--state <state>] [--fixture <name>] [--theme light]";

async function selectFirstWords(page: Page): Promise<void> {
  const paragraph = page
    .locator(".page-view:not([hidden]) .conotes-prose p")
    .first();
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
  templates: async (page) => {
    await showSidebar(page);
    await page.getByRole("button", { name: /Switch workspace/ }).click();
    await page.getByRole("menuitem", { name: "Add a template" }).click();
    await page.getByText("New pages can start as a copy").waitFor();
    await page.keyboard.type("Meeting notes");
    await page.keyboard.press("Enter");
    await showSidebar(page);
    await page
      .getByRole("tree", { name: "Templates" })
      .getByRole("treeitem", { name: "Meeting notes" })
      .waitFor();
  },
  instructions: async (page) => {
    await showSidebar(page);
    await page.getByRole("button", { name: /Switch workspace/ }).click();
    await page
      .getByRole("menuitem", { name: "Add agent instructions" })
      .click();
    await page.getByText("Agents follow this in every chat here.").waitFor();
    await page.getByRole("textbox", { name: "Page content" }).click();
    await page.keyboard.type("Use US spelling.");
  },
  history: async (page) => {
    await page.getByRole("button", { name: "Version history" }).click();
    await page
      .getByRole("region", { name: "Preview" })
      .locator(".conotes-prose")
      .waitFor();
  },
  selection: async (page) => {
    await selectFirstWords(page);
    await page.getByRole("toolbar", { name: "Selection" }).waitFor();
  },
  "link-form": async (page) => {
    await states.selection?.(page);
    await page.getByRole("button", { name: "Link", exact: true }).click();
    await page.getByRole("textbox", { name: "Link address" }).waitFor();
  },
  picture: async (page) => {
    await states.slash?.(page);
    await page.keyboard.type("image");
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("option", { name: "Image" }).click();
    await (
      await chooser
    ).setFiles(join(import.meta.dirname, "fixtures/notebook/Garden/beds.svg"));
    await page.getByRole("img", { name: "beds" }).last().waitFor();
  },
  slash: async (page) => {
    const editor = page.locator(".page-view:not([hidden]) .conotes-prose");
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
  "slash-none": async (page) => {
    await states.slash?.(page);
    await page.keyboard.type("zzz");
    await page.getByText("No matching command").waitFor();
  },
  ...agentStates,
  ...jobStates,
  ...mentionLooks,
  wiki: wikiNotes,
  "wiki-picker": wikiPicker,
  ...pluginStates,
  "long-chat": showLongReply,
  "long-ask": askLongQuestion,
  "long-job": runLongJob,
  ...signInStates,
  ...dialogLooks,
  "icon-picker": async (page) => {
    await page.locator(".page-view:not([hidden]) .conotes-title").hover();
    await page.getByRole("button", { name: "Add icon" }).click();
    await page.getByRole("dialog", { name: "Page icon" }).waitFor();
  },
  "page-icon": async (page) => {
    await page.locator(".page-view:not([hidden]) .conotes-title").hover();
    await page.getByRole("button", { name: "Add icon" }).click();
    await page.getByRole("button", { name: "🌱" }).click();
    await page.getByRole("button", { name: /^Change icon/ }).waitFor();
    await showSidebar(page);
  },
  linked: async (page) => {
    await page.goto(new URL("Reading%20list", page.url()).href);
    await linkFromReadingList(page);
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByRole("combobox", { name: "Search pages" }).fill("garden");
    await page
      .getByRole("option")
      .filter({ has: page.locator("strong", { hasText: /^Garden$/ }) })
      .click();
    const linked = page
      .locator(".page-view:not([hidden])")
      .getByRole("region", { name: "Linked from" });
    await linked.getByRole("button").waitFor();
    await linked.evaluate((element) => {
      element.scrollIntoView({ block: "center" });
    });
  },
  "template-menu": async (page) => {
    await showSidebar(page);
    await page
      .getByRole("treeitem", { name: "Reading list" })
      .click({ button: "right" });
    await page.getByRole("menuitem", { name: "Save as template" }).click();
    await page.getByRole("treeitem", { name: "Templates" }).waitFor();
    await showSidebar(page);
    await page
      .getByRole("navigation", { name: "Workspace" })
      .getByRole("button", { name: "New page", exact: true })
      .click();
    await page.getByRole("menu", { name: "New page" }).waitFor();
  },
  "no-page": async (page) => {
    await page.locator(".tab-name").first().click({ button: "middle" });
    await page.locator(".no-page").waitFor();
  },
  "chat-no-page": async (page) => {
    await page.locator(".tab-name").first().click({ button: "middle" });
    await page.locator(".no-page").waitFor();
    await page.getByRole("button", { name: "Chat", exact: true }).click();
    await page.locator(".chat-empty").waitFor();
  },
  "delete-chat": async (page) => {
    await agentStates.chat?.(page);
    await page.getByRole("button", { name: "Chat actions" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page.getByRole("dialog", { name: "Delete chat" }).waitFor();
  },
  folder: async (page) => {
    await page.goto(new URL("assets", page.url()).href);
    await page.locator(".page-files").waitFor();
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
  fixture: string;
  theme: string;
} {
  const { positionals, values } = parseArgs({
    args: args.filter((arg) => arg !== "--"),
    allowPositionals: true,
    options: {
      width: { type: "string", multiple: true },
      state: { type: "string" },
      theme: { type: "string", default: "dark" },
      fixture: { type: "string", default: "notebook" },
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
  const known = [
    ...Object.keys(states),
    ...Object.keys(teamLooks),
    ...Object.keys(homeLooks),
  ];
  if (stateName !== null && !known.includes(stateName)) {
    throw new Error(`${usage}\nKnown states: ${known.join(", ")}`);
  }
  return {
    path,
    widths,
    stateName,
    fixture: values.fixture,
    theme: values.theme,
  };
}

async function capture(
  page: Page,
  url: string,
  stateName: string | null,
): Promise<void> {
  await page.clock.setFixedTime(now);
  await page.goto(url);
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await page.locator(".conotes-prose").first().waitFor();
  const applyState = stateName === null ? undefined : states[stateName];
  if (applyState) await applyState(page);
}

async function reportAxe(page: Page, width: number): Promise<void> {
  const axe = await new AxeBuilder({ page }).analyze();
  for (const violation of axe.violations) {
    console.error(`axe ${violation.impact ?? ""} ${violation.id} at ${width}`);
  }
}

async function lookAtTeam(
  browser: Browser,
  stateName: string,
  width: number,
  folder: string,
): Promise<void> {
  const drive = teamLooks[stateName];
  if (drive === undefined) return;
  const team = await startTeam();
  const owner = await openContextPage(browser, screenFor(width));
  try {
    const shown = await drive(owner, team, browser);
    await shown.evaluate(async () => {
      await document.fonts.ready;
    });
    const file = join(folder, `${stateName}-${width}.png`);
    await shown.screenshot({ path: file, animations: "disabled" });
    await reportAxe(shown, width);
    console.log(file);
    if (shown !== owner) await shown.context().close();
  } finally {
    await owner.context().close();
    await team.close();
  }
}

async function look(args: string[]): Promise<void> {
  const { path, widths, stateName, fixture, theme } = readArgs(args);
  const folder = newRunFolder("look");
  const browser = await chromium.launch();
  browser.on("context", (context) => {
    void context.addInitScript((choice) => {
      if (window.top !== window) return;
      localStorage.setItem(
        "conotes.theme",
        JSON.stringify({ choice, custom: null }),
      );
    }, theme);
  });
  try {
    for (const width of widths) {
      if (stateName !== null && stateName in teamLooks) {
        await lookAtTeam(browser, stateName, width, folder);
        continue;
      }
      if (stateName !== null && stateName in homeLooks) {
        const page = await openContextPage(browser, screenFor(width));
        const { shown, close } = await lookAtHome(browser, stateName, page);
        await shown.evaluate(async () => {
          await document.fonts.ready;
        });
        const file = join(folder, `${stateName}-${width}.png`);
        await shown.screenshot({ path: file, animations: "disabled" });
        await reportAxe(shown, width);
        console.log(file);
        await close();
        await page.context().close();
        continue;
      }
      const app = await startApp(fixture);
      const context = await browser.newContext({
        viewport: screenFor(width),
        colorScheme: "dark",
        deviceScaleFactor: 2,
        locale: "en-US",
        timezoneId: "UTC",
      });
      const page = await context.newPage();
      await page.goto(app.url);
      page.on("console", (message) => {
        if (message.type() === "error") {
          console.error(`console error at ${width}: ${message.text()}`);
        }
      });
      await capture(page, app.url + path, stateName);
      const name = [fileSlug(path), width, stateName].filter(Boolean);
      const file = join(folder, `${name.join("-")}.png`);
      await page.screenshot({ path: file, animations: "disabled" });
      await reportAxe(page, width);
      await context.close();
      await app.close();
      console.log(file);
    }
  } finally {
    await browser.close();
  }
}

look(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
