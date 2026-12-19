import type { Page } from "@playwright/test";
import { editor, pageTitle } from "../support/app";
import { expectAccessible } from "../support/test";
import { expect, teamTest } from "../support/teamTest";
import {
  createInvitation,
  createViewLink,
  fillAccount,
  newPage,
  newTeamspace,
  openAsGuest,
  openPageNamed,
  openShare,
  openSwitcher,
  owner,
  pairComputer,
  setUpOwner,
  shareDialog,
  signIn,
  switcher,
} from "../support/teamSteps";

const editorPerson = {
  name: "Ben Ito",
  email: "ben@example.com",
  password: "another long one",
};

teamTest(
  "@team an owner invites an editor to write together and shares a page a guest can only read",
  async ({ team, people }) => {
    const ana = await people.open(1440, 900);

    await teamTest.step("the setup link creates the owner once", async () => {
      await ana.goto(team.setupLink);
      await expect(
        ana.getByRole("heading", { name: "Set up CoNotes" }),
      ).toBeVisible();
      await expect(ana.getByLabel("Setup code")).not.toHaveValue("");
      await expectAccessible(ana);
      await setUpOwner(ana, team.setupLink);
      await expect(pageTitle(ana)).toHaveText("Welcome");
      await expect(editor(ana)).toContainText("New teamspace…");
      await expect(editor(ana)).toContainText("Connect a computer.");
    });

    await teamTest.step("signing out and back in returns to work", async () => {
      await openSwitcher(ana);
      await ana.getByRole("menuitem", { name: "Sign out" }).click();
      await expect(ana.getByRole("heading", { name: "Sign in" })).toBeVisible();
      await expect(ana.getByText("You signed out.")).toBeVisible();
      await expectAccessible(ana);
      await signIn(ana, owner);
      await expect(switcher(ana)).toContainText("Private");
    });

    await teamTest.step(
      "the owner starts a teamspace with a page",
      async () => {
        await newTeamspace(ana, "Studio");
        await expect(pageTitle(ana)).toHaveText("Welcome");
        await expect(editor(ana)).toContainText("Invite people.");
        await pairComputer(ana, team, "Studio");
        await newPage(ana, "Roadmap", "First goal");
        await expect(editor(ana)).toContainText("First goal");
        await expect(ana).toHaveURL(/\/w\/[0-9a-f-]+\/Roadmap$/);
      },
    );

    let invitation = "";
    await teamTest.step("an invitation link is shown once", async () => {
      await openSwitcher(ana);
      await ana.getByRole("menuitem", { name: "Invite people…" }).click();
      const dialog = ana.getByRole("dialog", { name: "Invite people" });
      invitation = await createInvitation(dialog);
      expect(invitation).toMatch(/\/invite#.+/);
      await expectAccessible(ana);
      await ana.keyboard.press("Escape");
    });

    const ben = await people.open(1024, 768);
    await teamTest.step("the editor joins and writes live", async () => {
      await ben.goto(invitation);
      await expect(
        ben.getByRole("heading", { name: "Join Studio" }),
      ).toBeVisible();
      await fillAccount(ben, editorPerson);
      await ben
        .getByRole("button", { name: "Create account and join" })
        .click();
      await expect(switcher(ben)).toContainText("Studio");
      await openPageNamed(ben, "Roadmap");
      await editor(ben).click();
      await ben.keyboard.press("ControlOrMeta+End");
      await ben.keyboard.type(" and a second one");
      await expect(editor(ana)).toContainText("First goal and a second one");
      await editor(ana).click();
      await ana.keyboard.press("ControlOrMeta+End");
      await ana.keyboard.press("Enter");
      await ana.keyboard.type("Ana was here");
      await expect(editor(ben)).toContainText("Ana was here");
    });

    let link = "";
    await teamTest.step("the owner shares a view link", async () => {
      const dialog = await openShare(ana);
      await expect(dialog.getByText(editorPerson.email)).toBeVisible();
      link = await createViewLink(dialog);
      expect(link).toMatch(/\/share\/[0-9a-f-]+#.+/);
      await ana.keyboard.press("Escape");
      await expect(shareDialog(ana)).toBeHidden();
    });

    const gil = await people.open(390, 844);
    await teamTest.step("a guest opens it and cannot edit", async () => {
      await gil.goto(link);
      await expect(gil.getByRole("heading", { name: "Roadmap" })).toBeVisible();
      await gil.getByLabel("Your name").fill("Gil");
      await gil.getByRole("button", { name: "Open page" }).click();
      const page = gil.locator(".page-view:not([hidden]) .conotes-prose");
      await expect(page).toContainText("Ana was here");
      await expect(page).toHaveAttribute("contenteditable", "false");
      await expect(gil.getByText("View only")).toBeVisible();
      await expect(
        gil.getByRole("button", { name: "New page", exact: true }),
      ).toHaveCount(0);
      await expect(
        gil.getByRole("button", { name: "Sidebar", exact: true }),
      ).toHaveCount(0);
      await page.click();
      await gil.keyboard.type("Not allowed");
      await expect(page).not.toContainText("Not allowed");
      await expect(editor(ana)).not.toContainText("Not allowed");
      await expectAccessible(gil);
    });

    await teamTest.step("turning the link off ends the guest", async () => {
      const dialog = await openShare(ana);
      await dialog.getByRole("button", { name: "Turn off" }).click();
      await expect(
        gil.getByText("The link you opened was turned off", { exact: false }),
      ).toBeVisible();
    });
  },
);

async function dragAcross(page: Page, text: string): Promise<void> {
  const words = page
    .locator(".page-view:not([hidden]) .conotes-prose p")
    .getByText(text);
  const box = await words.boundingBox();
  if (box === null) throw new Error(`No text ${text}`);
  await page.mouse.move(box.x + 1, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 1, box.y + box.height / 2, {
    steps: 6,
  });
  await page.mouse.up();
}

teamTest(
  "@team a guest with a comment link comments on the page but cannot ask an agent",
  async ({ team, people }) => {
    const ana = await people.open(1440, 900);
    let link = "";
    await teamTest.step("the owner shares a comment link", async () => {
      await setUpOwner(ana, team.setupLink);
      await newTeamspace(ana, "Studio");
      await pairComputer(ana, team, "Studio");
      await newPage(ana, "Roadmap", "Ship the plan");
      const dialog = await openShare(ana);
      await dialog
        .getByRole("combobox", { name: "Role for a new link" })
        .selectOption("commenter");
      await dialog.getByRole("button", { name: "Create link" }).click();
      link = await dialog
        .getByLabel("Share link. Anyone with this link can comment")
        .inputValue();
      await ana.keyboard.press("Escape");
    });

    const gil = await people.open(1024, 768);
    await teamTest.step("the guest comments on a selection", async () => {
      await openAsGuest(gil, link, "Gil");
      await expect(gil.getByText("Comment only")).toBeVisible();
      await dragAcross(gil, "Ship the plan");
      const bubble = gil.getByRole("toolbar", { name: "Selection" });
      await expect(bubble.getByRole("button")).toHaveCount(1);
      await bubble
        .getByRole("button", { name: "Comment", exact: true })
        .click();
      await gil.getByRole("textbox", { name: "Comment" }).fill("Which plan?");
      await expect(
        gil.getByRole("textbox", { name: "Comment" }),
      ).toHaveAttribute("placeholder", "Add a comment…");
      await gil.getByRole("button", { name: "Comment", exact: true }).click();
      await expect(gil.locator(".comment-highlight")).toHaveText(
        "Ship the plan",
      );
      await expectAccessible(gil);
    });

    await teamTest.step("the owner sees the guest's comment", async () => {
      await expect(ana.locator(".comment-highlight")).toHaveText(
        "Ship the plan",
      );
    });
  },
);
