import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { startPluginDev } from "conotes";
import { editor, openApp, treeItem } from "../support/app";
import {
  createInvitation,
  fillAccount,
  newPage,
  newTeamspace,
  openShare,
  openSwitcher,
  pairComputer,
  setUpOwner,
} from "../support/teamSteps";
import { expect, teamTest } from "../support/teamTest";
import { expectAccessible, test } from "../support/test";

const repoRoot = join(import.meta.dirname, "..", "..");
const linksPlugin = join(repoRoot, "examples", "plugins", "links");
const imagesPlugin = join(repoRoot, "examples", "plugins", "images");

async function openPluginsDialog(page: Page): Promise<Locator> {
  await openSwitcher(page);
  await page.getByRole("menuitem", { name: "Plugins…" }).click();
  const dialog = page.getByRole("dialog", { name: "Plugins" });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function installFolder(page: Page, folder: string): Promise<void> {
  const dialog = await openPluginsDialog(page);
  await dialog.locator('input[type="file"]').setInputFiles(folder);
  await expect(
    dialog.getByText(/can read and change everything you can in CoNotes/),
  ).toBeVisible();
  await dialog.getByRole("button", { name: /^(Install|Update)$/ }).click();
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(dialog).toBeHidden();
}

test("links and images plugins work through the app object alone", async ({
  page,
  app,
  step,
}) => {
  await openApp(page);
  await installFolder(page, linksPlugin);
  await installFolder(page, imagesPlugin);
  const links = page.locator(".conotes-links-panel");
  const images = page.locator(".conotes-images-panel");

  await step("the links panel follows the page", async () => {
    await editor(page).click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.press("Enter");
    await page.keyboard.press("ControlOrMeta+Shift+L");
    const picker = page.getByRole("dialog", { name: "Link to page" });
    await picker.getByRole("searchbox").fill("Reading");
    await page.keyboard.press("Enter");
    await expect(picker).toHaveCount(0);
    await expect(
      editor(page).getByRole("link", { name: "Reading list" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Chat", exact: true }).click();
    await page.getByRole("button", { exact: true, name: "Links" }).click();
    await expect(
      links.getByRole("button", { name: "Reading list" }),
    ).toBeVisible();
    await writeFile(
      join(app.folder, "Sources.md"),
      "[Gone](Gone.md) [Beds](Garden/beds.svg) [Site](https://example.com/a)\n",
    );
    await treeItem(page, "Sources").click();
    await expect(links.getByRole("button", { name: /Gone/ })).toBeDisabled();
    await expect(links.getByText("https://example.com/a")).toBeVisible();
    await expect(links.getByRole("button", { name: "Beds" })).toBeVisible();
    await expectAccessible(page);
  });

  await step("the gallery inserts, stars and picks up pictures", async () => {
    await page.getByRole("button", { exact: true, name: "Images" }).click();
    const beds = images.getByRole("button", { name: "beds.svg", exact: true });
    await beds.click();
    await expect(editor(page).locator("img[alt=beds]")).toHaveCount(1);
    await images
      .getByRole("button", { name: "Add beds.svg to favourites" })
      .click();
    await expect(
      images.getByRole("button", { name: "Remove beds.svg from favourites" }),
    ).toBeVisible();
    await writeFile(
      join(app.folder, "new.svg"),
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><circle cx="2" cy="2" r="2"/></svg>',
    );
    await expect(
      images.getByRole("button", { name: "new.svg", exact: true }),
    ).toBeVisible();
    await images
      .getByRole("button", { name: "Favourites", exact: true })
      .click();
    await expect(
      images.getByRole("button", { name: "new.svg", exact: true }),
    ).toHaveCount(0);
    await expectAccessible(page);
  });

  await step("the setting and the switch survive a reload", async () => {
    const dialog = await openPluginsDialog(page);
    await dialog.getByRole("radio", { name: "Large" }).check();
    await dialog.getByRole("switch", { name: "Links" }).click();
    await expectAccessible(page);
    await dialog.getByRole("button", { name: "Done" }).click();
    await expect(
      page.getByRole("button", { exact: true, name: "Links" }),
    ).toHaveCount(0);
    await page.reload();
    const again = await openPluginsDialog(page);
    await expect(again.getByRole("radio", { name: "Large" })).toBeChecked();
    await expect(
      again.getByRole("switch", { name: "Links" }),
    ).not.toBeChecked();
    await again.getByRole("button", { name: "Done" }).click();
  });

  await step("the gallery fits a phone in the light theme", async () => {
    await page.evaluate(() => {
      localStorage.setItem(
        "conotes.theme",
        JSON.stringify({ choice: "light", custom: null }),
      );
    });
    await page.setViewportSize({ width: 390, height: 800 });
    await page.reload();
    await page.getByRole("button", { name: "Chat", exact: true }).click();
    await page.getByRole("button", { exact: true, name: "Images" }).click();
    await expect(
      images.getByRole("button", { name: "beds.svg", exact: true }),
    ).toBeVisible();
    await expectAccessible(page);
  });
});

test("a throwing plugin leaves the app usable and ?plugins=off pauses plugins", async ({
  page,
}) => {
  const brokenDir = await mkdtemp(join(tmpdir(), "conotes-e2e-broken-"));
  try {
    await writeFile(
      join(brokenDir, "manifest.json"),
      JSON.stringify({
        id: "broken",
        name: "Broken",
        version: "1.0.0",
        apiVersion: 1,
      }),
    );
    await writeFile(
      join(brokenDir, "main.js"),
      'export default function() { throw new Error("boom"); }\n',
    );
    await openApp(page);
    await installFolder(page, brokenDir);

    const dialog = await openPluginsDialog(page);
    await expect(dialog.getByRole("alert")).toContainText("boom");
    await dialog.getByRole("button", { name: "Done" }).click();

    await editor(page).click();
    await page.keyboard.type("Still works");
    await expect(editor(page)).toContainText("Still works");

    await page.goto(`${page.url()}?plugins=off`);
    await expect(page.getByText("Plugins are off")).toBeVisible();
    await page.getByRole("button", { name: "Turn back on" }).click();
    await expect(page.getByText("Plugins are off")).toHaveCount(0);
  } finally {
    await rm(brokenDir, { recursive: true, force: true });
  }
});

test("conotes plugin dev installs and reloads a plugin live", async ({
  page,
  app,
}) => {
  const pluginDir = await mkdtemp(join(tmpdir(), "conotes-e2e-dev-"));
  await writeFile(
    join(pluginDir, "manifest.json"),
    JSON.stringify({
      id: "live-dev",
      name: "Live Dev",
      version: "0.1.0",
      apiVersion: 1,
    }),
  );
  await writeFile(
    join(pluginDir, "main.js"),
    `export default function(app) {
  return app.ui.addPanel({
    id: "dev",
    name: "Dev One",
    icon: "artifact",
    mount(el) { el.textContent = "Version one"; },
  });
}
`,
  );
  await openApp(page);
  const dev = await startPluginDev(app.home, pluginDir, {
    log: () => undefined,
  });
  try {
    await page.getByRole("button", { name: "Chat", exact: true }).click();
    await expect(
      page.getByRole("button", { exact: true, name: "Dev One" }),
    ).toBeVisible();
    await page.getByRole("button", { exact: true, name: "Dev One" }).click();
    await expect(page.getByText("Version one")).toBeVisible();

    await writeFile(
      join(pluginDir, "main.js"),
      `export default function(app) {
  return app.ui.addPanel({
    id: "dev",
    name: "Dev Two",
    icon: "artifact",
    mount(el) { el.textContent = "Version two"; },
  });
}
`,
    );
    await expect(
      page.getByRole("button", { exact: true, name: "Dev Two" }),
    ).toBeVisible();
    await page.getByRole("button", { exact: true, name: "Dev Two" }).click();
    await expect(page.getByText("Version two")).toBeVisible();
  } finally {
    await dev.close();
    await rm(pluginDir, { recursive: true, force: true });
  }
});

teamTest(
  "a personal plugin installed by one member is invisible to another member",
  async ({ team, people }) => {
    const ana = await people.open(1440, 900);
    await setUpOwner(ana, team.setupLink);
    await newTeamspace(ana, "Shared");
    const link = await createInvitation(await openShare(ana));
    await ana.keyboard.press("Escape");

    const ben = await people.open(1440, 900);
    await ben.goto(link);
    await fillAccount(ben, {
      name: "Ben",
      email: "ben@example.com",
      password: "correct horse battery",
    });
    await ben.getByRole("button", { name: "Create account and join" }).click();
    await expect(ben).toHaveURL(/\/w\/[0-9a-f-]+/);

    await installFolder(ana, linksPlugin);
    await ana.getByRole("button", { name: "Chat", exact: true }).click();
    await expect(
      ana.getByRole("button", { exact: true, name: "Links" }),
    ).toBeVisible();

    await ben.getByRole("button", { name: "Chat", exact: true }).click();
    await expect(
      ben.getByRole("button", { exact: true, name: "Links" }),
    ).toHaveCount(0);
    const benDialog = await openPluginsDialog(ben);
    await expect(benDialog.getByText("No plugins installed.")).toBeVisible();
    await benDialog.getByRole("button", { name: "Done" }).click();
  },
);

teamTest(
  "on a team server the gallery shows a synced picture and keeps stars and settings",
  async ({ team, people }) => {
    const ana = await people.open(1440, 900);
    await setUpOwner(ana, team.setupLink);
    await newTeamspace(ana, "Pictures");
    await newPage(ana, "Plan", "Our pictures");
    const computer = await pairComputer(ana, team, "Pictures");
    const root = computer.mirror.folder;
    await expect
      .poll(() => readFile(join(root, "Plan.md"), "utf8"))
      .toContain("Our pictures");

    await installFolder(ana, imagesPlugin);
    await ana.getByRole("button", { name: "Chat", exact: true }).click();
    await ana.getByRole("button", { exact: true, name: "Images" }).click();
    const gallery = ana.locator(".conotes-images-panel");
    await expect(gallery.getByText("No matching images.")).toBeVisible();
    await writeFile(
      join(root, "dot.svg"),
      '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><circle cx="2" cy="2" r="2"/></svg>',
    );
    await gallery
      .getByRole("button", { name: "Add dot.svg to favourites" })
      .click();
    const starred = gallery.getByRole("button", {
      name: "Remove dot.svg from favourites",
    });
    await expect(starred).toBeVisible();
    const settings = await openPluginsDialog(ana);
    await settings.getByRole("radio", { name: "Large" }).check();
    await settings.getByRole("button", { name: "Done" }).click();

    await ana.reload();
    await ana.getByRole("button", { name: "Chat", exact: true }).click();
    await ana.getByRole("button", { exact: true, name: "Images" }).click();
    await expect(starred).toBeVisible();
    await expect(gallery.locator('[data-size="large"] img')).toHaveJSProperty(
      "naturalWidth",
      4,
    );
  },
);
