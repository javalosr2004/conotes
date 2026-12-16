import type { Browser, Page } from "@playwright/test";
import type { Team } from "./startTeam";
import {
  createInvitation,
  createViewLink,
  newPage,
  newTeamspace,
  openAsGuest,
  openShare,
  openSwitcher,
  setUpOwner,
} from "./teamSteps";

export async function openContextPage(
  browser: Browser,
  viewport: { width: number; height: number },
): Promise<Page> {
  const context = await browser.newContext({
    viewport,
    colorScheme: "dark",
    deviceScaleFactor: 2,
    locale: "en-US",
    timezoneId: "UTC",
  });
  return context.newPage();
}

type TeamLook = (owner: Page, team: Team, browser: Browser) => Promise<Page>;

async function ownerWithPage(owner: Page, team: Team): Promise<void> {
  await setUpOwner(owner, team.setupLink);
  await newTeamspace(owner, "Studio");
  await newPage(owner, "Roadmap", "Ship the first plan by Friday.");
}

export const teamLooks: Record<string, TeamLook> = {
  "team-setup": async (owner, team) => {
    await owner.goto(team.setupLink);
    await owner.getByRole("heading", { name: "Set up CoNotes" }).waitFor();
    return owner;
  },
  "team-sign-in": async (owner, team) => {
    await setUpOwner(owner, team.setupLink);
    await openSwitcher(owner);
    await owner.getByRole("menuitem", { name: "Sign out" }).click();
    await owner.getByRole("heading", { name: "Sign in" }).waitFor();
    return owner;
  },
  "team-switcher": async (owner, team) => {
    await ownerWithPage(owner, team);
    await openSwitcher(owner);
    await owner.getByRole("menu", { name: "Workspaces" }).waitFor();
    return owner;
  },
  "team-share": async (owner, team) => {
    await ownerWithPage(owner, team);
    const dialog = await openShare(owner);
    await createViewLink(dialog);
    await createInvitation(dialog);
    return owner;
  },
  "team-guest": async (owner, team, browser) => {
    await ownerWithPage(owner, team);
    const link = await createViewLink(await openShare(owner));
    const guest = await openContextPage(
      browser,
      owner.viewportSize() ?? { width: 1440, height: 900 },
    );
    await openAsGuest(guest, link, "Gil");
    return guest;
  },
};
