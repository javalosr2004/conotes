import { mkdir, rm, symlink } from "node:fs/promises";
import { join } from "node:path";
import type { Browser, Page } from "@playwright/test";
import { conotesInside } from "./cliInside";
import { approveFromHome, createFirstWorkspace } from "./homeSteps";
import { startHome } from "./startHome";
import type { HomeApp } from "./startHome";
import { startTeam } from "./startTeam";
import type { Team } from "./startTeam";
import { placesLooks } from "./placesLooks";
import { openContextPage } from "./teamLooks";
import { newTeamspace, openSwitcher, setUpOwner } from "./teamSteps";

export interface Look {
  page: Page;
  home: HomeApp;
  browser: Browser;
  team: () => Promise<Team>;
}

export type HomeLook = (look: Look) => Promise<Page>;

async function firstRun({ page, home }: Look): Promise<Page> {
  for (const name of ["Documents", "Music", "Pictures"]) {
    await mkdir(join(home.home, name));
  }
  await symlink(home.here, join(home.home, "Shared notes"));
  await page.goto(home.link);
  await page.getByRole("heading", { name: "Welcome to CoNotes" }).waitFor();
  return page;
}

async function withWorkspaces(look: Look): Promise<Page> {
  const page = await firstRun(look);
  const { home } = look;
  await createFirstWorkspace(page, "Garden");
  const old = join(home.here, "Old notes");
  const key = await page.evaluate(() =>
    window.localStorage.getItem("conotes:local-key"),
  );
  const headers = { "X-CoNotes-Key": key ?? "" };
  await page.request.post(`${home.url}/api/home/workspaces`, {
    headers,
    data: { name: "Old notes", location: home.here },
  });
  await page.request.post(`${home.url}/api/home/workspaces`, {
    headers,
    data: { name: "Reading list", location: join(home.home, "CoNotes") },
  });
  await rm(old, { recursive: true });
  await page.goto(home.url);
  await page.getByRole("heading", { name: "Workspaces" }).waitFor();
  return page;
}

async function joining(look: Look): Promise<{ page: Page; link: string }> {
  const page = await withWorkspaces(look);
  const team = await look.team();
  await page.getByRole("button", { name: "Join a team server" }).click();
  await page.getByLabel("Team server link").fill(team.url);
  await page.getByRole("button", { name: "Join", exact: true }).click();
  await page.getByText(/^Waiting for approval on/).waitFor();
  const link = look.home.opened[0];
  if (link === undefined) throw new Error("The approve page did not open");
  return { page, link };
}

async function joined(look: Look): Promise<Page> {
  const team = await look.team();
  const owner = await openContextPage(look.browser, {
    width: 1440,
    height: 900,
  });
  await setUpOwner(owner, team.setupLink);
  await newTeamspace(owner, "Studio");
  const { page, link } = await joining(look);
  await approveFromHome(owner, link, "Studio");
  await page.getByText("Connected").waitFor();
  await owner.context().close();
  return page;
}

export const homeLooks: Record<string, HomeLook> = {
  "home-first-run": firstRun,
  "home-where": async (look) => {
    const page = await firstRun(look);
    await page
      .getByRole("button", { name: "Change where it is saved" })
      .click();
    await page.getByRole("menu").waitFor();
    return page;
  },
  "home-folders": async (look) => {
    const page = await firstRun(look);
    await page.getByRole("button", { name: "Open a folder of notes" }).click();
    await page.getByRole("list", { name: "Folders" }).waitFor();
    return page;
  },
  "home-list": withWorkspaces,
  "home-new": async (look) => {
    const page = await withWorkspaces(look);
    await page.getByRole("button", { name: "New workspace" }).click();
    await page.getByLabel("Name").waitFor();
    return page;
  },
  "home-name-taken": async (look) => {
    const page = await withWorkspaces(look);
    await page.getByRole("button", { name: "New workspace" }).click();
    await page.getByLabel("Name").fill("Garden");
    await page.getByText("You already have a workspace called").waitFor();
    return page;
  },
  "home-join": async (look) => {
    const page = await withWorkspaces(look);
    await page.getByRole("button", { name: "Join a team server" }).click();
    await page.getByLabel("Team server link").waitFor();
    return page;
  },
  "home-join-invite": async (look) => {
    const page = await withWorkspaces(look);
    const team = await look.team();
    await page.getByRole("button", { name: "Join a team server" }).click();
    await page
      .getByLabel("Team server link")
      .fill(`${team.url}/invite#a-pasted-invitation`);
    await page.getByRole("button", { name: "Join", exact: true }).click();
    await page.waitForTimeout(1000);
    return page;
  },
  "home-approving": async (look) => (await joining(look)).page,
  "home-joined": joined,
  "home-locked": async ({ home, browser, page }) => {
    const stranger = await openContextPage(
      browser,
      page.viewportSize() ?? {
        width: 1440,
        height: 900,
      },
    );
    await stranger.goto(home.url);
    await stranger.getByRole("heading", { name: /from its link/ }).waitFor();
    return stranger;
  },
  "home-link-used": async ({ home, browser, page }) => {
    const link = home.link;
    const claimed = page.waitForResponse((response) =>
      response.url().endsWith("/api/local/key"),
    );
    await page.goto(link);
    await claimed;
    const stranger = await openContextPage(
      browser,
      page.viewportSize() ?? { width: 1440, height: 900 },
    );
    await stranger.goto(link);
    await stranger.getByText(/was used or is too old/).waitFor();
    return stranger;
  },
  ...placesLooks,
  "home-switcher": async (look) => {
    const page = await withWorkspaces(look);
    await page.getByRole("button", { name: /^Garden/ }).click();
    await openSwitcher(page);
    await page.getByRole("menu").waitFor();
    return page;
  },
  "home-switcher-inside": async (look) => {
    const page = await joined(look);
    const cli = await conotesInside(
      look.home.home,
      join(look.home.home, "CoNotes", "Garden"),
    );
    await cli.close();
    await page.goto(cli.link);
    await openSwitcher(page);
    await page.getByRole("menuitem", { name: "Studio" }).waitFor();
    return page;
  },
};

export async function lookAtHome(
  browser: Browser,
  stateName: string,
  page: Page,
): Promise<{ shown: Page; close: () => Promise<void> }> {
  const drive = homeLooks[stateName];
  if (drive === undefined) throw new Error(`No home look ${stateName}`);
  const home = await startHome();
  let team: Team | null = null;
  const shown = await drive({
    page,
    home,
    browser,
    team: async () => {
      team ??= await startTeam();
      return team;
    },
  });
  return {
    shown,
    close: async () => {
      if (shown !== page) await shown.context().close();
      await home.close();
      await team?.close();
    },
  };
}
