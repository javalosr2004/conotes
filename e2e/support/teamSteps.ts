import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import type { Locator, Page } from "@playwright/test";
import { expect } from "@playwright/test";
import type { ConnectedRuntime } from "conotes";
import { computerName } from "./startTeam";
import type { Team } from "./startTeam";

export const owner = {
  name: "Ana Ortiz",
  email: "ana@example.com",
  password: "correct horse battery",
};

export async function fillAccount(
  page: Page,
  person: { name: string; email: string; password: string },
): Promise<void> {
  await page.getByLabel("Your name").fill(person.name);
  await page.getByLabel("Email").fill(person.email);
  await page.getByLabel("Password").fill(person.password);
}

export async function setUpOwner(page: Page, setupLink: string): Promise<void> {
  await page.goto(setupLink);
  await fillAccount(page, owner);
  await page.getByRole("button", { name: "Create owner account" }).click();
  await expect(page).toHaveURL(/\/w\/[0-9a-f-]+(\/Welcome)?$/);
}

export function switcher(page: Page): Locator {
  return page.getByRole("button", { name: /^Workspace: / });
}

export async function showSidebar(page: Page): Promise<void> {
  const toggle = page.getByRole("button", { name: "Sidebar", exact: true });
  if ((await toggle.getAttribute("aria-expanded")) === "false") {
    await toggle.click();
  }
}

export async function openSwitcher(page: Page): Promise<void> {
  await showSidebar(page);
  await switcher(page).click();
}

export async function openPageNamed(page: Page, name: string): Promise<void> {
  await showSidebar(page);
  await page.getByRole("treeitem", { name }).click();
  await expect(
    page.locator(".page-view:not([hidden]) .conotes-title"),
  ).toHaveText(name);
}

export async function newTeamspace(page: Page, name: string): Promise<void> {
  await openSwitcher(page);
  await page.getByRole("menuitem", { name: "New teamspace…" }).click();
  const dialog = page.getByRole("dialog", { name: "New teamspace" });
  await dialog.getByLabel("Name").fill(name);
  await dialog.getByRole("button", { name: "Create teamspace" }).click();
  await expect(dialog).toBeHidden();
  await showSidebar(page);
  await expect(switcher(page)).toContainText(name);
}

export async function newPage(
  page: Page,
  title: string,
  body: string,
): Promise<void> {
  await showSidebar(page);
  await page
    .getByRole("button", { name: "New page", exact: true })
    .first()
    .click();
  await expect(
    page.locator(".page-view:not([hidden]) .conotes-title"),
  ).toBeFocused();
  await page.keyboard.type(title);
  await page.keyboard.press("Enter");
  await page.keyboard.type(body);
  await savedText(page, body);
}

async function savedText(page: Page, text: string): Promise<void> {
  const reader = await page.context().newPage();
  await reader.goto(page.url());
  await expect(
    reader.locator(".page-view:not([hidden]) .conotes-prose"),
  ).toContainText(text);
  await reader.close();
}

export function shareDialog(page: Page): Locator {
  return page.getByRole("dialog", { name: /^Share / });
}

export async function openShare(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const dialog = shareDialog(page);
  await expect(dialog.getByRole("heading", { name: "Links" })).toBeVisible();
  return dialog;
}

export async function signIn(
  page: Page,
  person: { email: string; password: string },
): Promise<void> {
  await page.getByLabel("Email").fill(person.email);
  await page.getByLabel("Password").fill(person.password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

export async function createInvitation(dialog: Locator): Promise<string> {
  await dialog.getByRole("button", { name: "Create invitation" }).click();
  return dialog.getByLabel("Invitation link").inputValue();
}

export async function createViewLink(dialog: Locator): Promise<string> {
  await dialog
    .getByRole("combobox", { name: "Role for a new link" })
    .selectOption("viewer");
  await dialog.getByRole("button", { name: "Create link" }).click();
  return dialog
    .getByLabel("Share link. Anyone with this link can view")
    .inputValue();
}

export async function openAsGuest(
  page: Page,
  link: string,
  name: string,
): Promise<void> {
  await page.goto(link);
  await page.getByLabel("Your name").fill(name);
  await page.getByRole("button", { name: "Open page" }).click();
  await page.locator(".page-view:not([hidden]) .conotes-prose").waitFor();
}

export async function approvePairing(
  page: Page,
  link: string,
  code: string,
  workspace: string,
): Promise<void> {
  await page.goto(link);
  await expect(
    page.getByRole("heading", { name: `Connect ${computerName}?` }),
  ).toBeVisible();
  await expect(page.getByText(code, { exact: true })).toBeVisible();
  await page
    .getByLabel("Workspace to copy there")
    .selectOption({ label: workspace });
  await page.getByRole("button", { name: `Connect ${computerName}` }).click();
  await expect(
    page.getByRole("heading", { name: "Computer connected" }),
  ).toBeVisible();
}

export async function pairComputer(
  page: Page,
  team: Team,
  workspace: string,
): Promise<ConnectedRuntime> {
  const computer = await team.connectComputer((link, code) =>
    approvePairing(page, link, code, workspace),
  );
  await page.getByRole("button", { name: `Open ${workspace}` }).click();
  await showSidebar(page);
  await expect(switcher(page)).toContainText(workspace);
  return computer;
}

export async function onThisComputer(
  page: Page,
  team: Team,
  computer: ConnectedRuntime,
): Promise<Locator> {
  const app = await team.openOnComputer(computer);
  await page.goto(app.link);
  const host = new URL(team.url).host;
  await page
    .getByRole("region", { name: `On ${host}` })
    .getByRole("button", { name: /^More for / })
    .click();
  await page
    .getByRole("menuitem", { name: "What it may do on this computer" })
    .click();
  return page.getByRole("dialog", { name: `This computer on ${host}` });
}

const builtCli = fileURLToPath(
  new URL("../../packages/cli/dist/conotes.mjs", import.meta.url),
);

export async function conotesOn(
  home: string,
  ...args: string[]
): Promise<void> {
  await promisify(execFile)(process.execPath, [builtCli, ...args], {
    cwd: home,
    env: { ...process.env, CONOTES_HOME: home },
  });
}

export async function openPluginsDialog(page: Page): Promise<Locator> {
  await openSwitcher(page);
  await page.getByRole("menuitem", { name: "Plugins…" }).click();
  const dialog = page.getByRole("dialog", { name: "Plugins" });
  await expect(dialog).toBeVisible();
  return dialog;
}
