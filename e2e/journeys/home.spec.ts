import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { editor, pageTitle } from "../support/app";
import {
  approveFromHome,
  chooseRemoteAgents,
  createFirstWorkspace,
  expect,
  folderBrowser,
  homeTest,
  openWebsite,
  showAllWorkspaces,
} from "../support/homeSteps";
import { startHome } from "../support/startHome";
import { teamTest } from "../support/teamTest";
import {
  newPage,
  newTeamspace,
  openSwitcher,
  setUpOwner,
  showSidebar,
} from "../support/teamSteps";
import { expectAccessible } from "../support/test";

function chatPanel(page: Page): Locator {
  return page.getByRole("complementary", { name: "Chat" });
}

function row(page: Page, name: string): Locator {
  return page.getByRole("listitem").filter({ hasText: name });
}

homeTest(
  "npx conotes opens on Workspaces, the first workspace opens on a welcome page, and an agent answers there",
  async ({ page, homeApp }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    await homeTest.step("the first run asks for one thing", async () => {
      const link = homeApp.link;
      await page.goto(link);
      await expect(
        page.getByRole("heading", { name: "Welcome to CoNotes" }),
      ).toBeVisible();
      expect(page.url()).not.toContain("#");
      expect(await page.context().cookies()).toEqual([]);
      const browser = page.context().browser();
      if (browser === null) throw new Error("No browser");
      const another = await browser.newPage();
      await another.goto(link);
      await expect(
        another.getByRole("heading", { name: "Welcome to CoNotes" }),
      ).toBeVisible();
      await another.close();
      await expect(page.getByLabel("Name")).toHaveValue("My notes");
      await expect(page.getByText("~/CoNotes/My notes")).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Create your first workspace" }),
      ).toBeVisible();
      await expectAccessible(page);
    });

    await homeTest.step(
      "it can be saved here or in any folder on this computer",
      async () => {
        await page
          .getByRole("button", { name: "Change where it is saved" })
          .click();
        await expect(
          page.getByRole("menuitemcheckbox", { name: "In ~/CoNotes" }),
        ).toHaveAttribute("aria-checked", "true");
        await page
          .getByRole("menuitemcheckbox", { name: "Here, in ~/Projects" })
          .click();
        await expect(page.getByText("~/Projects/My notes")).toBeVisible();
        await page
          .getByRole("button", { name: "Change where it is saved" })
          .click();
        await page
          .getByRole("menuitemcheckbox", { name: "Choose another folder…" })
          .click();
        const browser = folderBrowser(page, "Where to save it");
        await expect(browser.getByText("~/Projects")).toBeVisible();
        await expect(browser.getByText("No folders in here")).toBeVisible();
        await browser.getByRole("button", { name: "Up one folder" }).click();
        await expect(browser.getByText("~", { exact: true })).toBeVisible();
        await expect(browser.getByRole("list", { name: "Folders" })).toHaveText(
          /Projects/,
        );
        await expect(browser.getByText(".conotes")).toHaveCount(0);
        await browser.getByLabel("Show hidden folders").check();
        await expect(browser.getByText(".conotes")).toBeVisible();
        await expectAccessible(page);
        await browser.getByRole("button", { name: "Projects" }).click();
        await expect(browser.getByText("~/Projects")).toBeVisible();
        await browser.getByRole("button", { name: "Home" }).click();
        await browser.getByRole("button", { name: "Save it here" }).click();
        await expect(browser).toHaveCount(0);
        await expect(page.getByText("~/My notes")).toBeVisible();
        await page
          .getByRole("button", { name: "Change where it is saved" })
          .click();
        await page
          .getByRole("menuitemcheckbox", { name: "In ~/CoNotes" })
          .click();
      },
    );

    await homeTest.step(
      "creating it opens the workspace on its welcome page",
      async () => {
        await createFirstWorkspace(page, "Garden");
        await expect(pageTitle(page)).toHaveText("Welcome");
        await expect(editor(page)).toContainText(
          "Your pages are Markdown files in this folder",
        );
        await expectAccessible(page);
      },
    );

    await homeTest.step(
      "the agent picker shows the agents found on this computer",
      async () => {
        await page.getByRole("button", { name: "Chat", exact: true }).click();
        await chatPanel(page)
          .getByRole("button", { name: "Fake agent", exact: true })
          .click();
        await expect(
          page.getByRole("menuitemcheckbox", { name: "Fake agent" }),
        ).toBeVisible();
        await expect(
          page.getByRole("menuitemcheckbox", { name: "Fake locked" }),
        ).toBeVisible();
        await page.keyboard.press("Escape");
        const composer = chatPanel(page).getByRole("textbox", {
          name: /^Message/,
        });
        await composer.fill("Say hello");
        await composer.press("Enter");
        await expect(
          chatPanel(page).getByText("Here is a streamed reply."),
        ).toBeVisible();
      },
    );

    await homeTest.step(
      "all workspaces are a click away, and open again from the list",
      async () => {
        await showAllWorkspaces(page);
        await expect(row(page, "Garden")).toContainText("~/CoNotes/Garden");
        await expectAccessible(page);
        await page.getByRole("button", { name: /^Garden/ }).click();
        await expect(pageTitle(page)).toHaveText("Welcome");
      },
    );

    const old = join(homeApp.here, "Old notes");
    await homeTest.step(
      "an existing folder of notes opens as a workspace",
      async () => {
        await mkdir(old);
        await writeFile(join(old, "Ideas.md"), "# Ideas\n\nA greenhouse.\n");
        await showAllWorkspaces(page);
        await page
          .getByRole("button", { name: "Open a folder of notes" })
          .click();
        const browser = folderBrowser(page, "Open a folder of notes");
        await browser.getByRole("button", { name: "Here" }).click();
        await browser.getByRole("button", { name: "Old notes" }).click();
        await browser.getByRole("button", { name: "Open this folder" }).click();
        await expect(pageTitle(page)).toHaveText("Ideas");
        await expect(editor(page)).toContainText("A greenhouse.");
      },
    );

    await homeTest.step(
      "a folder that went away shows as missing and can be removed",
      async () => {
        await rm(old, { recursive: true });
        await showAllWorkspaces(page);
        const missing = row(page, "Old notes");
        await expect(missing).toContainText("Missing");
        await expectAccessible(page);
        await missing
          .getByRole("button", { name: "Remove Old notes from this list" })
          .click();
        await expect(missing).toHaveCount(0);
        await expect(row(page, "Garden")).toBeVisible();
      },
    );

    await homeTest.step(
      "a name already on this computer is pointed out, with the next free one",
      async () => {
        await expect(
          page.getByRole("heading", { name: "On this computer" }),
        ).toBeVisible();
        await page.getByRole("button", { name: "New workspace" }).click();
        const name = page.getByLabel("Name");
        await name.fill("garden");
        await expect(
          page.getByText("You already have a workspace called “garden”."),
        ).toBeVisible();
        await expectAccessible(page);
        await page.getByRole("button", { name: "Name it “garden 2”" }).click();
        await expect(name).toHaveValue("garden 2");
        await expect(
          page.getByText("You already have a workspace called"),
        ).toHaveCount(0);
      },
    );
  },
);

teamTest(
  "@team a person joins a team server from the home, the owner approves, and a turn runs on that computer",
  async ({ team, people }) => {
    const ana = await people.open(1440, 900);
    await teamTest.step("the owner has a teamspace", async () => {
      await setUpOwner(ana, team.setupLink);
      await newTeamspace(ana, "Garden");
      await newTeamspace(ana, "Studio");
      await newPage(ana, "Roadmap", "Ship the editor.");
    });

    const home = await startHome();
    try {
      const local = await people.open(1440, 900);
      await teamTest.step(
        "joining from the home starts pairing and opens the approve page",
        async () => {
          await local.goto(home.link);
          await local
            .getByRole("button", { name: "Join a team server" })
            .click();
          const address = local.getByLabel("Team server link");
          const join = local.getByRole("button", { name: "Join", exact: true });
          const invitation = `${team.url}/invite#a-pasted-invitation`;
          await address.fill(invitation);
          const opening = local.waitForEvent("popup");
          await join.click();
          const invited = await opening;
          await expect(invited).toHaveURL(invitation);
          await invited.close();
          await expect(address).toHaveValue(team.url);
          await chooseRemoteAgents(local);
          await join.click();
          await expect(
            local.getByText(/^Waiting for approval on/),
          ).toBeVisible();
          await expect.poll(() => home.opened.length).toBe(1);
          const link = home.opened[0] ?? "";
          const code = new URL(link).hash.slice(1);
          await expect(local.getByText(code, { exact: true })).toBeVisible();
          await expectAccessible(local);
          await approveFromHome(ana, link, "Studio");
        },
      );

      await teamTest.step(
        "the server's workspace appears in the home",
        async () => {
          const joined = row(local, "Studio");
          await expect(joined).toContainText("Connected");
          await expect(joined.getByRole("link")).toHaveAttribute(
            "href",
            /^\/w\/[0-9a-f-]+$/,
          );
          await expectAccessible(local);
          const website = await openWebsite(local, "Studio");
          await website.waitForURL(/\/w\/[0-9a-f-]+/);
          expect(website.url().startsWith(team.url)).toBe(true);
          await website.close();
        },
      );

      await teamTest.step(
        "a local workspace's header lists the server's workspace too",
        async () => {
          await local.getByRole("button", { name: "New workspace" }).click();
          await local.getByLabel("Name").fill("Notes");
          await local.getByRole("button", { name: "Create workspace" }).click();
          await openSwitcher(local);
          const studio = local.getByRole("menuitemcheckbox", {
            name: "Studio",
          });
          await expect(studio).toBeVisible();
          await expectAccessible(local);
          await studio.click();
          await expect(
            local.getByRole("button", { name: /^Workspace: Studio/ }),
          ).toBeVisible();
          expect(local.url().startsWith(home.url)).toBe(true);
          await showAllWorkspaces(local);
        },
      );

      await teamTest.step("a turn runs on this computer", async () => {
        await ana.getByRole("button", { name: "Open Studio" }).click();
        await showSidebar(ana);
        await ana.getByRole("treeitem", { name: "Roadmap" }).click();
        await ana.getByRole("button", { name: "Chat", exact: true }).click();
        const composer = chatPanel(ana).getByRole("textbox", {
          name: /^Message/,
        });
        await composer.fill("Say hello");
        await composer.press("Enter");
        await expect(
          chatPanel(ana).getByText("Here is a streamed reply."),
        ).toBeVisible();
      });

      await teamTest.step(
        "another of the server's workspaces connects beside the first",
        async () => {
          await row(local, "Studio")
            .getByRole("button", { name: /^More for / })
            .click();
          await local
            .getByRole("menuitem", { name: "Connect more workspaces" })
            .click();
          await expect.poll(() => home.opened.length).toBe(2);
          const link = home.opened[1] ?? "";
          await ana.goto(link);
          const offered = ana.getByRole("group", {
            name: "Workspaces to copy there",
          });
          const garden = offered.getByRole("checkbox", { name: "Garden" });
          await expect(garden).toBeChecked();
          await expect(
            offered.getByRole("checkbox", { name: "Studio" }),
          ).toHaveCount(0);
          await expectAccessible(ana);
          await approveFromHome(ana, link, "Garden");
          await expect(row(local, "Garden")).toContainText("Connected");
          await expect(row(local, "Studio")).toContainText("Connected");
          await row(local, "Garden")
            .getByRole("button", { name: /^More for / })
            .click();
          await local
            .getByRole("menuitem", { name: "Leave this workspace" })
            .click();
          await expect(row(local, "Garden")).toHaveCount(0);
          await expect(row(local, "Studio")).toContainText("Connected");
        },
      );

      await teamTest.step("leaving the server forgets it", async () => {
        await row(local, "Studio")
          .getByRole("button", { name: /^More for / })
          .click();
        await local
          .getByRole("menuitem", { name: "Leave this server" })
          .click();
        await expect(row(local, "Studio")).toHaveCount(0);
      });
    } finally {
      await home.close();
    }
  },
);
