import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import {
  approveFromHome,
  createFirstWorkspace,
  expect,
  homeTest,
} from "../support/homeSteps";
import {
  addFolderMenu,
  chatPanel,
  makeCode,
  openPlaces,
  pickFolder,
  placeNames,
  placesDialog,
} from "../support/placesLooks";
import { startHome } from "../support/startHome";
import { teamTest } from "../support/teamTest";
import {
  newPage,
  newTeamspace,
  setUpOwner,
  showSidebar,
} from "../support/teamSteps";
import { expectAccessible } from "../support/test";

async function ask(page: Page, text: string): Promise<void> {
  const composer = chatPanel(page).getByRole("textbox", { name: /^Message/ });
  await composer.fill(text);
  await composer.press("Enter");
}

async function openChat(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  await expect(
    chatPanel(page).getByRole("textbox", { name: /^Message/ }),
  ).toBeVisible();
}

async function chooseFolder(page: Page): Promise<void> {
  await addFolderMenu(page).click();
  await page.getByRole("menuitem", { name: "Choose a folder…" }).click();
}

homeTest(
  "a chat works in the folders a person picks on their computer, and new chats start where they chose",
  async ({ page, homeApp }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await makeCode(homeApp.home);
    const app = join(homeApp.home, "code", "app");
    const site = join(homeApp.home, "code", "site");

    await homeTest.step("a new chat works in the workspace", async () => {
      await page.goto(homeApp.link);
      await createFirstWorkspace(page, "Garden");
      await openChat(page);
      await expect(placeNames(page)).toHaveCount(0);
    });

    await homeTest.step(
      "the home folder, hidden and system folders cannot be picked",
      async () => {
        await mkdir(join(homeApp.home, ".ssh"), { recursive: true });
        await chooseFolder(page);
        const browser = page.getByRole("dialog", { name: "Add a folder" });
        const add = browser.getByRole("button", { name: "Add this folder" });
        await expect(add).toBeDisabled();
        await expect(add).toHaveAccessibleDescription(
          "Open a folder inside your home folder to add it.",
        );
        await browser.getByLabel("Show hidden folders").check();
        await browser
          .getByRole("button", { name: ".ssh", exact: true })
          .click();
        await add.click();
        await expect(browser.getByRole("alert")).toHaveText(
          "CoNotes does not use hidden or system folders, such as ~/.ssh. Choose another folder.",
        );
        await expectAccessible(page);
        await browser.getByRole("button", { name: "Close" }).click();
        await expect(placeNames(page)).toHaveCount(0);
      },
    );

    await homeTest.step(
      "the first folder picked becomes the workspace's, and that can be undone",
      async () => {
        await chooseFolder(page);
        const browser = page.getByRole("dialog", { name: "Add a folder" });
        await browser
          .getByRole("button", { name: "code", exact: true })
          .click();
        await browser.getByRole("button", { name: "app", exact: true }).click();
        await browser.getByRole("button", { name: "Add this folder" }).click();
        await expect(placeNames(page)).toHaveText(["app"]);
        const made = chatPanel(page)
          .getByRole("status")
          .filter({ hasText: "Also for new chats here" });
        await expect(made).toBeVisible();
        await expectAccessible(page);
        await made.getByRole("button", { name: "Undo" }).click();
        await expect(made).toHaveCount(0);
        await openPlaces(page);
        const dialog = placesDialog(page);
        await expect(dialog.getByLabel("This workspace")).not.toBeChecked();
      },
    );

    await homeTest.step(
      "a second folder moved first is where the agent starts",
      async () => {
        await pickFolder(page, ["code", "site"]);
        const dialog = placesDialog(page);
        await dialog.getByRole("button", { name: "Move site up" }).click();
        await expect(
          dialog.getByRole("listitem").filter({ hasText: "Starts here" }),
        ).toContainText("site");
        await dialog.getByRole("button", { name: "Close" }).click();
        await expect(placeNames(page)).toHaveText(["site", "app"]);
      },
    );

    await homeTest.step(
      "the agent works in the first folder and may use the others",
      async () => {
        await ask(page, "Where are you");
        await expect(
          chatPanel(page).getByText(
            new RegExp(`^Working in ${site} with ${app}, .+Garden$`),
          ),
        ).toBeVisible();
        await expect(placeNames(page)).toHaveText(["site", "app"]);
      },
    );

    await homeTest.step(
      "a file is attached from the composer, and a place is removed from its chip",
      async () => {
        await chatPanel(page)
          .getByRole("button", { name: "Add a file" })
          .click();
        const browser = page.getByRole("dialog", { name: "Add a file" });
        await browser
          .getByRole("button", { name: "code", exact: true })
          .click();
        await browser.getByRole("button", { name: "brief.md" }).click();
        await browser.waitFor({ state: "detached" });
        await expect(placeNames(page)).toHaveText(["site", "app"]);
        await expect(
          chatPanel(page).getByRole("button", { name: "1 more" }),
        ).toBeVisible();
        await chatPanel(page)
          .getByRole("button", { name: "Remove app" })
          .click();
        await expect(placeNames(page)).toHaveText(["site", "brief.md"]);
        await expect(
          chatPanel(page).getByRole("button", { name: "1 more" }),
        ).toHaveCount(0);
      },
    );

    await homeTest.step(
      "the chat keeps its folders, and a new chat starts in the workspace",
      async () => {
        await chatPanel(page).getByRole("button", { name: "New chat" }).click();
        await expect(placeNames(page)).toHaveCount(0);
        await addFolderMenu(page).click();
        await page.getByRole("menuitem", { name: /^site/ }).click();
        await expect(placeNames(page)).toHaveText(["site"]);
        await openPlaces(page);
        await expect(placesDialog(page).getByText("~/code/site")).toBeVisible();
        await placesDialog(page).getByLabel("This workspace").click();
        await expect(
          placesDialog(page).getByLabel("This workspace"),
        ).toBeChecked();
        await placesDialog(page).getByRole("button", { name: "Close" }).click();
        await chatPanel(page).getByRole("button", { name: "New chat" }).click();
        await expect(placeNames(page)).toHaveText(["site"]);
        await chatPanel(page)
          .getByRole("button", { name: "All chats" })
          .click();
        await chatPanel(page)
          .getByRole("button", { name: /Where are you/ })
          .click();
        await expect(placeNames(page)).toHaveText(["site", "brief.md"]);
      },
    );
  },
);

teamTest(
  "@team a team chat's folders are picked in the local app of the computer that runs it, and the team sees only names",
  async ({ team, people }) => {
    const ana = await people.open(1440, 900);
    await teamTest.step("the owner has a teamspace", async () => {
      await setUpOwner(ana, team.setupLink);
      await newTeamspace(ana, "Studio");
      await newPage(ana, "Roadmap", "Ship the editor.");
    });

    const home = await startHome();
    try {
      await makeCode(home.home);
      const app = join(home.home, "code", "app");
      const laptop = await ana.context().newPage();
      await teamTest.step("this computer joins the server", async () => {
        await laptop.goto(home.link);
        await createFirstWorkspace(laptop, "Garden");
        await laptop.goto(home.url);
        await laptop
          .getByRole("button", { name: "Join a team server" })
          .click();
        await laptop.getByLabel("Team server link").fill(team.url);
        await laptop.getByRole("button", { name: "Join", exact: true }).click();
        await expect.poll(() => home.opened.length).toBe(1);
        await approveFromHome(ana, home.opened[0] ?? "", "Studio");
        await expect(laptop.getByText("Connected")).toBeVisible();
      });

      const studio = await teamTest.step(
        "opening the server from the home lets its chats pick folders here",
        async () => {
          const opened = laptop.context().waitForEvent("page");
          await laptop
            .getByRole("listitem")
            .filter({ hasText: "Studio" })
            .getByRole("link")
            .click();
          const page = await opened;
          await expect(page).toHaveURL(/\/w\/[0-9a-f-]+(\/[^#]*)?$/);
          await showSidebar(page);
          await page.getByRole("treeitem", { name: "Roadmap" }).click();
          await openChat(page);
          await expect(placeNames(page)).toHaveCount(0);
          return page;
        },
      );

      let placesUrl = "";
      await teamTest.step(
        "the folder button opens this computer's local app to pick",
        async () => {
          const opened = studio.context().waitForEvent("page");
          await chatPanel(studio)
            .getByRole("button", { name: "Choose folders" })
            .click();
          const picker = await opened;
          await expect(picker).toHaveURL(new RegExp(`^${home.url}/places#`));
          placesUrl = picker.url();
          await expect(
            picker.getByRole("heading", { name: "Where this chat works" }),
          ).toBeVisible();
          await picker.getByRole("button", { name: "Add folder…" }).click();
          const browser = picker.getByRole("dialog", { name: "Add a folder" });
          await browser
            .getByRole("button", { name: "code", exact: true })
            .click();
          await browser
            .getByRole("button", { name: "app", exact: true })
            .click();
          await browser
            .getByRole("button", { name: "Add this folder" })
            .click();
          await expect(picker.getByText("~/code/app")).toBeVisible();
          await expectAccessible(picker);
          await picker.close();
          await studio.bringToFront();
          await studio.evaluate(() => window.dispatchEvent(new Event("focus")));
          await expect(placeNames(studio)).toHaveText(["app"]);
          await expect(studio.getByText(app)).toHaveCount(0);
        },
      );

      await teamTest.step(
        "a browser that never opened the local app is told to open it from its link",
        async () => {
          const stranger = await people.open(390, 844);
          const scope = new URL(placesUrl);
          await stranger.goto(`${home.url}/places${scope.hash}`);
          await expect(
            stranger.getByRole("heading", {
              name: "Open CoNotes from its link",
            }),
          ).toBeVisible();
          await expect(
            stranger.getByText("conotes open", { exact: true }),
          ).toBeVisible();
          await expect(stranger.getByText("Where this chat works")).toHaveCount(
            0,
          );
          await expectAccessible(stranger);
        },
      );

      await teamTest.step("the turn runs in that folder", async () => {
        await ask(studio, "Where are you");
        await expect(
          chatPanel(studio).getByText(new RegExp(`^Working in ${app} with `)),
        ).toBeVisible();
      });

      await teamTest.step(
        "a device that does not run the agents says where to pick",
        async () => {
          await studio.evaluate(() => {
            window.localStorage.removeItem("conotes:pickers");
          });
          await studio.reload();
          await openChat(studio);
          await expect(placeNames(studio)).toHaveText(["app"]);
          await chatPanel(studio)
            .getByRole("button", { name: "Choose folders" })
            .click();
          await expect(
            chatPanel(studio).getByText(
              "Pick folders on the computer that runs your agents",
            ),
          ).toBeVisible();
          await expectAccessible(studio);
        },
      );
    } finally {
      await home.close();
    }
  },
);
