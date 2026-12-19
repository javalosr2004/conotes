import type { Browser, Locator, Page } from "@playwright/test";
import type { Team } from "./startTeam";
import { openChatPanel, sidePanel } from "./jobSteps";
import {
  createInvitation,
  fillAccount,
  createViewLink,
  newPage,
  newTeamspace,
  openAsGuest,
  onThisComputer,
  openShare,
  openSwitcher,
  pairComputer,
  setUpOwner,
  showSidebar,
  switcher,
} from "./teamSteps";
import { serveUpdates } from "./updateSteps";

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

async function askUnlimited(owner: Page, team: Team): Promise<Locator> {
  await ownerWithPage(owner, team);
  const computer = await pairComputer(owner, team, "Studio");
  const settings = await onThisComputer(owner, team, computer);
  await settings.getByRole("switch", { name: /^Share / }).click();
  await settings.getByRole("switch", { name: /without limits/ }).click();
  const dialog = owner.getByRole("dialog", {
    name: "Let members' agents run without limits?",
  });
  await dialog.waitFor();
  return dialog;
}

export const teamLooks: Record<string, TeamLook> = {
  "team-setup": async (owner, team) => {
    await owner.goto(team.setupLink);
    await owner.getByRole("heading", { name: "Set up CoNotes" }).waitFor();
    return owner;
  },
  "team-welcome": async (owner, team) => {
    await setUpOwner(owner, team.setupLink);
    await owner.getByText("Connect a computer.").waitFor();
    return owner;
  },
  "team-sign-in": async (owner, team) => {
    await setUpOwner(owner, team.setupLink);
    await openSwitcher(owner);
    await owner.getByRole("menuitem", { name: "Sign out" }).click();
    await owner.getByRole("heading", { name: "Sign in" }).waitFor();
    return owner;
  },
  "team-new-teamspace": async (owner, team) => {
    await setUpOwner(owner, team.setupLink);
    await openSwitcher(owner);
    await owner.getByRole("menuitem", { name: "New teamspace…" }).click();
    await owner.getByRole("dialog", { name: "New teamspace" }).waitFor();
    return owner;
  },
  "team-new-teamspace-made": async (owner, team) => {
    await setUpOwner(owner, team.setupLink);
    await newTeamspace(owner, "Studio");
    await owner.waitForTimeout(500);
    return owner;
  },
  "team-no-computer": async (owner, team) => {
    await setUpOwner(owner, team.setupLink);
    await owner.getByText("Connect a computer.").waitFor();
    await openChatPanel(owner);
    await sidePanel(owner)
      .getByRole("textbox")
      .or(sidePanel(owner).getByRole("button"))
      .first()
      .waitFor();
    return owner;
  },
  "team-switcher": async (owner, team) => {
    await ownerWithPage(owner, team);
    await openSwitcher(owner);
    await owner.getByRole("menu", { name: "Workspaces" }).waitFor();
    return owner;
  },
  "team-server-settings": async (owner, team) => {
    await ownerWithPage(owner, team);
    await openSwitcher(owner);
    await owner.getByRole("menuitem", { name: "Server settings…" }).click();
    await owner.getByRole("switch", { name: "Allow remote agents" }).waitFor();
    return owner;
  },
  "team-update-menu": async (owner, team) => {
    (await serveUpdates(owner)).publish();
    await ownerWithPage(owner, team);
    await openSwitcher(owner);
    await owner.getByRole("menuitem", { name: "Check for updates…" }).click();
    await owner.getByRole("button", { name: /^Update to/ }).waitFor();
    await owner.keyboard.press("Escape");
    await openSwitcher(owner);
    await owner.getByRole("menuitem", { name: /^Update available/ }).waitFor();
    return owner;
  },
  "team-update-available": async (owner, team) => {
    (await serveUpdates(owner)).publish();
    await ownerWithPage(owner, team);
    await openSwitcher(owner);
    await owner.getByRole("menuitem", { name: "Check for updates…" }).click();
    await owner.getByRole("button", { name: /^Update to/ }).waitFor();
    return owner;
  },
  "team-share": async (owner, team) => {
    await ownerWithPage(owner, team);
    const dialog = await openShare(owner);
    await createViewLink(dialog);
    await createInvitation(dialog);
    return owner;
  },
  "team-invite": async (owner, team) => {
    await ownerWithPage(owner, team);
    await openSwitcher(owner);
    await owner.getByRole("menuitem", { name: "Invite people…" }).click();
    await createInvitation(owner.getByRole("dialog"));
    return owner;
  },
  "team-add-people": async (owner, team, browser) => {
    await ownerWithPage(owner, team);
    const invite = async (): Promise<Locator> => {
      await openSwitcher(owner);
      await owner.getByRole("menuitem", { name: "Invite people…" }).click();
      return owner.getByRole("dialog");
    };
    const link = await createInvitation(await invite());
    await owner.keyboard.press("Escape");
    const ben = await openContextPage(browser, { width: 1024, height: 768 });
    await ben.goto(link);
    await fillAccount(ben, {
      name: "Ben",
      email: "ben@example.com",
      password: "a long password",
    });
    await ben.getByRole("button", { name: "Create account and join" }).click();
    await switcher(ben).waitFor();
    await newTeamspace(owner, "Garden");
    await (await invite()).getByLabel("Person to add").waitFor();
    return owner;
  },
  "team-pair": async (owner, team) => {
    await ownerWithPage(owner, team);
    let shown: () => void = () => undefined;
    const ready = new Promise<void>((resolve) => {
      shown = resolve;
    });
    team
      .connectComputer(async (link) => {
        await owner.goto(link);
        await owner.getByRole("button", { name: /^Connect / }).waitFor();
        shown();
        await new Promise<never>(() => undefined);
      })
      .catch(() => undefined);
    await ready;
    return owner;
  },
  "team-computers": async (owner, team) => {
    await ownerWithPage(owner, team);
    await pairComputer(owner, team, "Studio");
    await showSidebar(owner);
    await owner.getByRole("button", { name: "Computers" }).click();
    await owner.getByRole("dialog", { name: "Computers" }).waitFor();
    return owner;
  },
  "team-remove-computer": async (owner, team) => {
    await ownerWithPage(owner, team);
    await pairComputer(owner, team, "Studio");
    await showSidebar(owner);
    await owner.getByRole("button", { name: "Computers" }).click();
    const computers = owner.getByRole("dialog", { name: "Computers" });
    await computers.getByRole("button", { name: "Remove" }).click();
    await computers.getByRole("button", { name: "Keep it" }).waitFor();
    return owner;
  },
  "team-computer-rules": async (owner, team, browser) => {
    await ownerWithPage(owner, team);
    const computer = await pairComputer(owner, team, "Studio");
    const local = await openContextPage(
      browser,
      owner.viewportSize() ?? { width: 1440, height: 900 },
    );
    const share = (await onThisComputer(local, team, computer)).getByRole(
      "switch",
      { name: /^Share / },
    );
    await share.click();
    await share.and(local.locator(":checked")).waitFor();
    await local.context().close();
    await showSidebar(owner);
    await owner.getByRole("button", { name: "Computers" }).click();
    const dialog = owner.getByRole("dialog", { name: "Computers" });
    await dialog
      .getByRole("link", { name: "Change on this computer" })
      .waitFor();
    await dialog
      .getByRole("link", { name: "Change on this computer" })
      .scrollIntoViewIfNeeded();
    return owner;
  },
  "team-local-settings": async (owner, team) => {
    await ownerWithPage(owner, team);
    const computer = await pairComputer(owner, team, "Studio");
    await (await onThisComputer(owner, team, computer)).waitFor();
    return owner;
  },
  "team-unlimited-ask": async (owner, team) => {
    await askUnlimited(owner, team);
    return owner;
  },
  "team-unlimited": async (owner, team) => {
    const dialog = await askUnlimited(owner, team);
    await dialog.getByRole("button", { name: "Allow" }).click();
    const unlimited = owner.getByRole("switch", { name: /without limits/ });
    await unlimited.and(owner.locator(":checked")).waitFor();
    await unlimited.scrollIntoViewIfNeeded();
    return owner;
  },
  "team-shared": async (owner, team, browser) => {
    await ownerWithPage(owner, team);
    const computer = await pairComputer(owner, team, "Studio");
    const local = await openContextPage(
      browser,
      owner.viewportSize() ?? { width: 1440, height: 900 },
    );
    const share = (await onThisComputer(local, team, computer)).getByRole(
      "switch",
      { name: /^Share / },
    );
    await share.click();
    await share.and(local.locator(":checked")).waitFor();
    await local.close();
    const invitation = await createInvitation(await openShare(owner));
    await owner.keyboard.press("Escape");
    const member = await openContextPage(
      browser,
      owner.viewportSize() ?? { width: 1440, height: 900 },
    );
    await member.goto(invitation);
    await fillAccount(member, {
      name: "Ben Ito",
      email: "ben@example.com",
      password: "another long one",
    });
    await member
      .getByRole("button", { name: "Create account and join" })
      .click();
    await showSidebar(member);
    await member.getByRole("button", { name: "Computers" }).click();
    await member.getByRole("heading", { name: "Shared with you" }).waitFor();
    return member;
  },
  "team-waiting": async (owner, team) => {
    await ownerWithPage(owner, team);
    const computer = await pairComputer(owner, team, "Studio");
    if ((owner.viewportSize()?.width ?? 1440) < 760) {
      await owner.keyboard.press("Escape");
    }
    await openChatPanel(owner);
    const composer = sidePanel(owner).getByRole("textbox", {
      name: /^Message/,
    });
    await composer.fill("Say hello");
    await composer.press("Enter");
    await sidePanel(owner).getByText("Here is a streamed reply.").waitFor();
    await computer.close();
    await composer.fill("Say hello while it is off");
    await composer.press("Enter");
    await sidePanel(owner)
      .getByText(/^Waiting for /)
      .waitFor();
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
