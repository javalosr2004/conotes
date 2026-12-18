import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { homeViewSchema } from "@conotes/protocol";
import type { HomeLook, Look } from "./homeLooks";
import { approveFromHome, createFirstWorkspace } from "./homeSteps";
import { openContextPage } from "./teamLooks";
import { newPage, newTeamspace, setUpOwner, showSidebar } from "./teamSteps";

export function chatPanel(page: Page): Locator {
  return page.locator(".side-panel, .side-sheet");
}

export function placeNames(page: Page): Locator {
  return chatPanel(page).locator(".place-chip-name");
}

export function addFolderMenu(page: Page): Locator {
  return chatPanel(page).getByRole("button", { name: "Add a folder" });
}

export async function openPlaces(page: Page): Promise<void> {
  await addFolderMenu(page).click();
  await page.getByRole("menuitem", { name: "Where this chat works…" }).click();
  await placesDialog(page).waitFor();
}

export function placesDialog(page: Page): Locator {
  return page.getByRole("dialog", { name: "Where this chat works" });
}

export async function makeCode(home: string): Promise<void> {
  await mkdir(join(home, "code", "app", ".git"), { recursive: true });
  await writeFile(
    join(home, "code", "app", ".git", "HEAD"),
    "ref: refs/heads/main\n",
  );
  await mkdir(join(home, "code", "site"), { recursive: true });
  await writeFile(join(home, "code", "brief.md"), "# Brief\n");
}

async function openChat(page: Page): Promise<void> {
  const toggle = page.getByRole("button", { name: "Chat", exact: true });
  if ((await toggle.getAttribute("aria-expanded")) !== "true") {
    await toggle.click();
  }
  await chatPanel(page)
    .getByRole("textbox", { name: /^Message/ })
    .waitFor();
}

export async function pickFolder(
  page: Page,
  path: readonly string[],
): Promise<void> {
  await placesDialog(page).getByRole("button", { name: "Add folder…" }).click();
  const browser = page.getByRole("dialog", { name: "Add a folder" });
  for (const name of path) {
    await browser.getByRole("button", { name, exact: true }).click();
  }
  await browser.getByRole("button", { name: "Add this folder" }).click();
  await browser.waitFor({ state: "detached" });
}

export async function pickFile(
  page: Page,
  path: readonly string[],
): Promise<void> {
  await placesDialog(page).getByRole("button", { name: "Add file…" }).click();
  const browser = page.getByRole("dialog", { name: "Add a file" });
  for (const name of path) {
    await browser.getByRole("button", { name, exact: true }).click();
  }
  await browser.waitFor({ state: "detached" });
}

async function localChat({ page, home }: Look): Promise<Page> {
  await makeCode(home.home);
  await page.goto(home.link);
  await createFirstWorkspace(page, "Garden");
  await openChat(page);
  return page;
}

async function editing(look: Look): Promise<Page> {
  const page = await localChat(look);
  await openPlaces(page);
  await placesDialog(page).getByText("Add folder…").waitFor();
  return page;
}

async function picked(look: Look): Promise<Page> {
  const page = await editing(look);
  await pickFolder(page, ["code", "app"]);
  await placesDialog(page).getByRole("status").waitFor();
  return page;
}

async function several(look: Look): Promise<Page> {
  const page = await picked(look);
  await pickFolder(page, ["code", "site"]);
  await pickFile(page, ["code", "brief.md"]);
  await placesDialog(page).getByText("brief.md", { exact: true }).waitFor();
  return page;
}

async function closeEditor(page: Page): Promise<void> {
  await placesDialog(page).getByRole("button", { name: "Close" }).click();
  await placesDialog(page).waitFor({ state: "detached" });
}

async function teamChat(
  look: Look,
): Promise<{ owner: Page; runtimeId: string }> {
  const team = await look.team();
  const owner = await openContextPage(
    look.browser,
    look.page.viewportSize() ?? { width: 1440, height: 900 },
  );
  await setUpOwner(owner, team.setupLink);
  await newTeamspace(owner, "Studio");
  await newPage(owner, "Roadmap", "Ship the first plan by Friday.");
  await makeCode(look.home.home);
  const { page, home } = look;
  await page.goto(home.link);
  await createFirstWorkspace(page, "Garden");
  await page.goto(home.url);
  await page.getByRole("button", { name: "Join a team server" }).click();
  await page.getByLabel("Team server link").fill(team.url);
  await page.getByRole("button", { name: "Join", exact: true }).click();
  await page.getByText(/^Waiting for approval on/).waitFor();
  await approveFromHome(owner, home.opened[0] ?? "", "Studio");
  await page.getByText("Connected").waitFor();
  const key = await page.evaluate(() =>
    window.localStorage.getItem("conotes:local-key"),
  );
  const headers = { "X-CoNotes-Key": key ?? "" };
  const view = homeViewSchema.parse(
    await (await page.request.get(`${home.url}/api/home`, { headers })).json(),
  );
  const joined = view.servers.find((server) => server.state === "joined");
  if (joined?.state !== "joined") throw new Error("Not joined");
  await page.request.post(`${home.url}/api/home/places`, {
    headers,
    data: {
      server: joined.server,
      workspaceId: joined.workspaceId,
      chatId: null,
      pages: [],
      change: {
        kind: "default",
        level: "workspace",
        places: [{ kind: "folder", path: join(home.home, "code", "app") }],
      },
    },
  });
  await owner.getByRole("button", { name: "Open Studio" }).click();
  await showSidebar(owner);
  await owner.getByRole("treeitem", { name: "Roadmap" }).click();
  await openChat(owner);
  await placeNames(owner).getByText("app", { exact: true }).waitFor();
  return { owner, runtimeId: joined.runtimeId };
}

export const placesLooks: Record<string, HomeLook> = {
  "places-chip-empty": localChat,
  "places-editor-empty": editing,
  "places-browse": async (look) => {
    const page = await editing(look);
    await placesDialog(page)
      .getByRole("button", { name: "Add folder…" })
      .click();
    const browser = page.getByRole("dialog", { name: "Add a folder" });
    await browser.getByRole("button", { name: "code", exact: true }).click();
    await browser.getByRole("button", { name: "app", exact: true }).waitFor();
    return page;
  },
  "places-browse-home": async (look) => {
    const page = await editing(look);
    await placesDialog(page)
      .getByRole("button", { name: "Add folder…" })
      .click();
    await page
      .getByText("Open a folder inside your home folder to add it.")
      .waitFor();
    return page;
  },
  "places-refused": async (look) => {
    await mkdir(join(look.home.home, ".ssh"), { recursive: true });
    const page = await editing(look);
    await placesDialog(page)
      .getByRole("button", { name: "Add folder…" })
      .click();
    const browser = page.getByRole("dialog", { name: "Add a folder" });
    await browser.getByLabel("Show hidden folders").check();
    await browser.getByRole("button", { name: ".ssh", exact: true }).click();
    await browser.getByRole("button", { name: "Add this folder" }).click();
    await browser
      .getByRole("alert")
      .getByText(/hidden or system/)
      .waitFor();
    return page;
  },
  "places-browse-file": async (look) => {
    const page = await editing(look);
    await placesDialog(page).getByRole("button", { name: "Add file…" }).click();
    const browser = page.getByRole("dialog", { name: "Add a file" });
    await browser.getByRole("button", { name: "code", exact: true }).click();
    await browser.getByRole("button", { name: "brief.md" }).waitFor();
    return page;
  },
  "places-picked": picked,
  "places-several": several,
  "places-chip": async (look) => {
    const page = await several(look);
    await closeEditor(page);
    await chatPanel(page).getByRole("button", { name: "1 more" }).waitFor();
    return page;
  },
  "places-menu": async (look) => {
    const page = await several(look);
    await closeEditor(page);
    await addFolderMenu(page).click();
    await page.getByRole("menu").waitFor();
    return page;
  },
  "places-gone": async (look) => {
    const page = await picked(look);
    await closeEditor(page);
    await rm(join(look.home.home, "code", "app"), { recursive: true });
    await page.reload();
    await openChat(page);
    await chatPanel(page).locator('.place-chip[data-note="true"]').waitFor();
    return page;
  },
  "places-only-first": async (look) => {
    const page = await several(look);
    await closeEditor(page);
    await chatPanel(page).locator(".agent-pick").first().click();
    await page.getByRole("menuitemcheckbox", { name: "Fake narrow" }).click();
    const composer = chatPanel(page).getByRole("textbox", { name: /^Message/ });
    await composer.fill("Where are you");
    await composer.press("Enter");
    await chatPanel(page)
      .getByText(/^Working in /)
      .waitFor();
    await chatPanel(page).locator('.place-chip[data-note="true"]').waitFor();
    await chatPanel(page).locator(".place-chip .chip-open").first().click();
    await placesDialog(page)
      .getByText(/can only work in the first folder/)
      .waitFor();
    return page;
  },
  "places-team": async (look) => (await teamChat(look)).owner,
  "places-team-elsewhere": async (look) => {
    const { owner } = await teamChat(look);
    await chatPanel(owner)
      .getByRole("button", { name: "Choose folders" })
      .click();
    await owner
      .getByText("Pick folders on the computer that runs your agents")
      .waitFor();
    return owner;
  },
  "places-pick-locked": async ({ home, browser, page }) => {
    const stranger = await openContextPage(
      browser,
      page.viewportSize() ?? { width: 1440, height: 900 },
    );
    const params = new URLSearchParams({
      server: "https://team.example",
      workspace: crypto.randomUUID(),
      chat: crypto.randomUUID(),
      pages: "",
    });
    await stranger.goto(`${home.url}/places#${params.toString()}`);
    await stranger.getByRole("heading", { name: /from its link/ }).waitFor();
    return stranger;
  },
  "places-pick-page": async (look) => {
    const { owner } = await teamChat(look);
    const { page, home } = look;
    const workspaceId =
      /\/w\/([^/]+)/.exec(new URL(owner.url()).pathname)?.[1] ?? "";
    const params = new URLSearchParams({
      server: new URL(owner.url()).origin,
      workspace: workspaceId,
      chat: crypto.randomUUID(),
      pages: "",
    });
    await page.goto(`${home.url}/places#${params.toString()}`);
    await page.getByText("Starts here").waitFor();
    await owner.context().close();
    return page;
  },
};
