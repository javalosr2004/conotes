import { mkdir, rm, symlink } from "node:fs/promises";
import { join } from "node:path";
import type { Browser, Page } from "@playwright/test";
import { homeViewSchema } from "@conotes/protocol";
import { conotesInside } from "./cliInside";
import {
  approveFromHome,
  chooseRemoteAgents,
  createFirstWorkspace,
  startMoveFromHome,
} from "./homeSteps";
import { startHome } from "./startHome";
import type { HomeApp } from "./startHome";
import { startTeam } from "./startTeam";
import type { Team } from "./startTeam";
import { chatPanel, placesLooks } from "./placesLooks";
import { openContextPage } from "./teamLooks";
import {
  newTeamspace,
  openSwitcher,
  owner as ownerAccount,
  setUpOwner,
  signIn,
} from "./teamSteps";
import { localHeaders } from "./startHome";

export interface Look {
  page: Page;
  home: HomeApp;
  browser: Browser;
  team: () => Promise<Team>;
}

const wide = { width: 1440, height: 900 };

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
  const headers = await localHeaders(home.url);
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
  await chooseRemoteAgents(page);
  await page.getByRole("button", { name: "Join", exact: true }).click();
  await page.getByText(/^Waiting for approval on/).waitFor();
  const link = look.home.opened[0];
  if (link === undefined) throw new Error("The approve page did not open");
  return { page, link };
}

async function joinApproval(look: Look): Promise<Page> {
  const team = await look.team();
  const { width, height } = look.page.viewportSize() ?? wide;
  const owner = await openContextPage(look.browser, { width, height });
  await setUpOwner(owner, team.setupLink);
  for (const name of ["Studio", "Garden", "Research"]) {
    await newTeamspace(owner, name);
  }
  const { link } = await joining(look);
  await owner.goto(link);
  await owner.getByRole("checkbox", { name: "Studio" }).waitFor();
  return owner;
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

async function agentPlace(look: Look): Promise<Page> {
  const page = await joined(look);
  await page.getByRole("button", { name: "More for Studio" }).click();
  await page
    .getByRole("menuitem", { name: "What it may do on this computer" })
    .click();
  await page.getByText("Your agents also work from").waitFor();
  return page;
}

async function bothChats(look: Look): Promise<Page> {
  const page = await joined(look);
  const link = page.getByRole("link", { name: /Studio/ });
  const path = (await link.getAttribute("href")) ?? "";
  await page.goto(new URL(path, look.home.url).href);
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  const chats = chatPanel(page);
  const pick = chats.locator(".agent-pick").first();
  for (const name of ["Fake agent", "Fake agent, only on this computer"]) {
    await chats.getByRole("button", { name: "New chat" }).click();
    await pick.click();
    await page.getByRole("menuitemcheckbox", { name, exact: true }).click();
    const composer = chats.getByRole("textbox", { name: /^Message/ });
    await composer.fill("Say hello");
    await composer.press("Enter");
    await chats
      .getByRole("article")
      .getByText("Here is a streamed reply.")
      .waitFor();
  }
  return page;
}

async function agentsHere(look: Look): Promise<Page> {
  const page = await agentPlace(look);
  await page.getByRole("button", { name: "Keep them here" }).click();
  await page.getByText("Agents stay here").waitFor();
  return page;
}

async function agentNotice(look: Look): Promise<Page> {
  const page = await joined(look);
  await page.route("**/api/home", async (route) => {
    const response = await route.fetch();
    const view = homeViewSchema.parse(await response.json());
    const servers = view.servers.map((server) => ({
      ...server,
      undecided: true,
    }));
    await route.fulfill({ response, json: { ...view, servers } });
  });
  await page.reload();
  await page.getByRole("button", { name: "Leave as is" }).waitFor();
  return page;
}

async function moving(look: Look): Promise<{ page: Page; owner: Page }> {
  const team = await look.team();
  const owner = await openContextPage(look.browser, wide);
  await setUpOwner(owner, team.setupLink);
  const page = await withWorkspaces(look);
  await startMoveFromHome(page, "Garden", team.url);
  await owner.goto(look.home.opened[0] ?? "");
  await owner.getByRole("button", { name: "Move Garden here" }).waitFor();
  return { page, owner };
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
  "home-move": async (look) => {
    const page = await withWorkspaces(look);
    await page.getByRole("button", { name: "More for Garden" }).click();
    await page.getByRole("menuitem", { name: "Move to a server…" }).click();
    await page.getByRole("dialog").waitFor();
    return page;
  },
  "home-moving": async (look) => (await moving(look)).page,
  "home-move-approve": async (look) => {
    const { owner } = await moving(look);
    await owner.setViewportSize(look.page.viewportSize() ?? wide);
    return owner;
  },
  "home-moved": async (look) => {
    const { page, owner } = await moving(look);
    await owner.getByRole("button", { name: "Move Garden here" }).click();
    await page.getByText("Connected").waitFor();
    await page.getByText(/^Garden moved to/).waitFor();
    return page;
  },
  "home-join-approve": joinApproval,
  "home-join-connected": async (look) => {
    const owner = await joinApproval(look);
    await owner.getByRole("button", { name: /^Connect / }).click();
    await owner.getByRole("heading", { name: "Computer connected" }).waitFor();
    return owner;
  },
  "home-moved-beside": async (look) => {
    const page = await joined(look);
    const team = await look.team();
    await startMoveFromHome(page, "Garden", team.url);
    const owner = await openContextPage(look.browser, wide);
    await owner.goto(look.home.opened.at(-1) ?? "");
    await signIn(owner, ownerAccount);
    await owner.getByRole("button", { name: "Move Garden here" }).click();
    await page.getByText(/^Garden moved to/).waitFor();
    await page.getByText("Connected").nth(1).waitFor();
    return page;
  },
  "home-approving": async (look) => (await joining(look)).page,
  "home-joined": joined,
  "home-agents-remote": agentPlace,
  "home-agents-notice": agentNotice,
  "home-agents-here": agentsHere,
  "home-chats-both": async (look) => {
    const page = await bothChats(look);
    await chatPanel(page).getByRole("button", { name: "All chats" }).click();
    await page.getByText("Only here").waitFor();
    return page;
  },
  "home-chats-pick": async (look) => {
    const page = await bothChats(look);
    await chatPanel(page).getByRole("button", { name: "New chat" }).click();
    await chatPanel(page).locator(".agent-pick").first().click();
    await page.getByRole("menu").waitFor();
    return page;
  },
  "home-agents-allow": async (look) => {
    const page = await agentsHere(look);
    await page.getByRole("button", { name: "Allow remote use" }).click();
    await page.getByRole("dialog", { name: /^Use your agents/ }).waitFor();
    return page;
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
