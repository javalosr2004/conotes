import { editor, openApp, pageTitle, tabs, treeItem } from "../support/app";
import { expect, expectAccessible, test } from "../support/test";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
});

test("tabs switch and close without reloading a page", async ({
  page,
  server,
  step,
}) => {
  const tab = (name: string) =>
    tabs(page).getByRole("button", { name, exact: true });

  await step("opening pages adds a tab for each", async () => {
    await openApp(page);
    await treeItem(page, "Garden").click();
    await treeItem(page, "Reading list").click();
    await expect(tabs(page).getByRole("listitem")).toHaveCount(3);
    await expect(tab("Reading list")).toHaveAttribute("aria-current", "page");
    await expectAccessible(page);
  });

  await step(
    "switching back keeps what was typed and does not reload",
    async () => {
      await tab("Garden").click();
      await editor(page).click();
      await page.keyboard.press("End");
      await page.keyboard.type(" Typed here.");
      await tab("Welcome").click();
      await expect(pageTitle(page)).toHaveValue("Welcome");
      await tab("Garden").click();
      await expect(editor(page)).toContainText("Typed here.");
      const snapshots = server.received.filter(
        (message) => message.type === "page.subscribe",
      );
      expect(snapshots).toHaveLength(3);
    },
  );

  await step(
    "the close button closes a tab and the neighbor takes over",
    async () => {
      await tabs(page).getByRole("button", { name: "Close Garden" }).click();
      await expect(tab("Garden")).toBeHidden();
      await expect(tab("Reading list")).toHaveAttribute("aria-current", "page");
      await expect(page).toHaveURL(/\/Reading%20list$/);
    },
  );

  await step("a middle click closes a tab too", async () => {
    await tab("Welcome").click({ button: "middle" });
    await expect(tabs(page).getByRole("listitem")).toHaveCount(1);
  });

  await step("closing the last tab offers a new page", async () => {
    await tabs(page)
      .getByRole("button", { name: "Close Reading list" })
      .click();
    await expect(
      page.getByRole("main").getByRole("button", { name: "New page" }),
    ).toBeVisible();
    await expectAccessible(page);
  });
});

test("quick find searches page text and opens the result", async ({
  page,
  step,
}) => {
  const dialog = page.getByRole("dialog", { name: "Search" });
  const input = dialog.getByRole("combobox", { name: "Search pages" });
  const results = dialog.getByRole("listbox", { name: "Results" });

  await step("Ctrl or Cmd K opens search with recent pages", async () => {
    await openApp(page);
    await page.keyboard.press("ControlOrMeta+k");
    await expect(input).toBeFocused();
    await expect(results.getByRole("option").first()).toBeVisible();
    await expectAccessible(page);
  });

  await step(
    "typing finds pages by their text and highlights the match",
    async () => {
      await input.fill("seed lib");
      await expect(results.getByRole("option")).toHaveCount(1);
      await expect(results.getByRole("option")).toContainText("Reading list");
      await expect(results.locator("mark")).not.toHaveCount(0);
      await input.fill("tomato");
      await expect(dialog.getByText("2 pages")).toBeVisible();
      await input.fill("zzzz");
      await expect(dialog.getByText("No pages match")).toBeVisible();
    },
  );

  await step("arrow keys choose a result and Enter opens it", async () => {
    await input.fill("tomato");
    await expect(results.getByRole("option")).toHaveCount(2);
    await expect(results.getByRole("option").first()).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await page.keyboard.press("ArrowDown");
    const second = results.getByRole("option").nth(1);
    await expect(second).toHaveAttribute("aria-selected", "true");
    const title = (await second.locator("strong").textContent()) ?? "";
    await page.keyboard.press("Enter");
    await expect(dialog).toBeHidden();
    await expect(pageTitle(page)).toHaveValue(title);
    await expect(treeItem(page, title)).toHaveAttribute("aria-current", "page");
  });

  await step("Escape closes search and returns focus", async () => {
    const button = page.getByRole("button", { name: "Search" }).first();
    await button.click();
    await expect(input).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(button).toBeFocused();
  });
});

test("menus work from the keyboard", async ({ page, step }) => {
  const more = page.getByRole("button", { name: "More for beds.svg" });
  const menu = page.getByRole("menu");

  await step(
    "a file's menu opens with its first enabled item active",
    async () => {
      await openApp(page, "/Garden");
      await treeItem(page, "Garden").focus();
      await page.keyboard.press("ArrowRight");
      await more.focus();
      await page.keyboard.press("Enter");
      await expect(
        menu.getByRole("menuitem", { name: "Move to…" }),
      ).toBeFocused();
      await expect(
        menu.getByRole("menuitem", { name: "Rename" }),
      ).toHaveAttribute("aria-disabled", "true");
      await expectAccessible(page);
    },
  );

  await step(
    "arrows wrap and skip disabled items, Home and End jump",
    async () => {
      await page.keyboard.press("ArrowDown");
      await expect(
        menu.getByRole("menuitem", { name: "Move to trash" }),
      ).toBeFocused();
      await page.keyboard.press("ArrowDown");
      await expect(
        menu.getByRole("menuitem", { name: "Move to…" }),
      ).toBeFocused();
      await page.keyboard.press("ArrowUp");
      await expect(
        menu.getByRole("menuitem", { name: "Move to trash" }),
      ).toBeFocused();
      await page.keyboard.press("Home");
      await expect(
        menu.getByRole("menuitem", { name: "Move to…" }),
      ).toBeFocused();
      await page.keyboard.press("End");
      await expect(
        menu.getByRole("menuitem", { name: "Move to trash" }),
      ).toBeFocused();
    },
  );

  await step(
    "Escape closes the menu and focus returns to its button",
    async () => {
      await page.keyboard.press("Escape");
      await expect(menu).toBeHidden();
      await expect(more).toBeFocused();
    },
  );

  await step("Tab closes the menu", async () => {
    await page.keyboard.press("Enter");
    await expect(menu).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(menu).toBeHidden();
  });

  await step("Space chooses the active item", async () => {
    await more.focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Home");
    await page.keyboard.press(" ");
    await expect(
      page.getByRole("dialog", { name: "Move beds.svg" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
  });

  await step(
    "the context menu key opens a page's menu and Enter chooses",
    async () => {
      await treeItem(page, "Welcome").focus();
      await page.keyboard.press("Shift+F10");
      await expect(
        menu.getByRole("menuitem", { name: "New page inside" }),
      ).toBeFocused();
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      await expect(
        treeItem(page, "Welcome").getByRole("textbox", { name: "Page name" }),
      ).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(treeItem(page, "Welcome")).toBeVisible();
    },
  );
});
