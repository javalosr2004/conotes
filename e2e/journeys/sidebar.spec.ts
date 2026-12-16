import {
  openApp,
  pageTitle,
  tabs,
  tree,
  treeItem,
  treeNames,
} from "../support/app";
import { expect, expectAccessible, test } from "../support/test";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
});

test("the page tree works with the keyboard alone", async ({
  page,
  server,
  step,
}) => {
  await step("the tree has one tab stop on the open page", async () => {
    await openApp(page);
    expect(server.workspace.name).toBe("Notebook");
    await expect(treeItem(page, "Welcome")).toHaveAttribute("tabindex", "0");
    await expect(treeItem(page, "Garden")).toHaveAttribute("tabindex", "-1");
    await treeItem(page, "Welcome").focus();
    await expect(treeItem(page, "Welcome")).toHaveCSS("outline-style", "solid");
  });

  await step(
    "arrow keys move between pages and open and close a parent",
    async () => {
      await page.keyboard.press("ArrowDown");
      await expect(treeItem(page, "Garden")).toBeFocused();
      await expect(treeItem(page, "Garden")).toHaveAttribute(
        "aria-expanded",
        "false",
      );
      await page.keyboard.press("ArrowRight");
      await expect(treeItem(page, "Garden")).toHaveAttribute(
        "aria-expanded",
        "true",
      );
      await page.keyboard.press("ArrowRight");
      await expect(treeItem(page, "beds.svg")).toBeFocused();
      await expect(treeItem(page, "beds.svg")).toHaveAttribute(
        "aria-level",
        "2",
      );
      await page.keyboard.press("ArrowDown");
      await expect(treeItem(page, "Planting plan")).toBeFocused();
      await page.keyboard.press("ArrowLeft");
      await expect(treeItem(page, "Garden")).toBeFocused();
      await page.keyboard.press("ArrowLeft");
      await expect(treeItem(page, "Garden")).toHaveAttribute(
        "aria-expanded",
        "false",
      );
      await page.keyboard.press("End");
      await expect(treeItem(page, "Reading list")).toBeFocused();
      await page.keyboard.press("Home");
      await expect(treeItem(page, "Welcome")).toBeFocused();
      await expectAccessible(page);
    },
  );

  await step("Enter opens the focused page in a tab", async () => {
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await expect(pageTitle(page)).toHaveValue("Reading list");
    await expect(treeItem(page, "Reading list")).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  await step(
    "Alt and the arrow keys move a page among its siblings",
    async () => {
      await treeItem(page, "Reading list").focus();
      await page.keyboard.press("Alt+ArrowUp");
      await expect
        .poll(() => treeNames(page))
        .toEqual(["Welcome", "Reading list", "Garden"]);
      await expect(treeItem(page, "Reading list")).toBeFocused();
      await page.keyboard.press("Alt+ArrowUp");
      await expect
        .poll(() => treeNames(page))
        .toEqual(["Reading list", "Welcome", "Garden"]);
    },
  );

  await step("F2 renames a page inline", async () => {
    await page.keyboard.press("F2");
    const field = tree(page).getByRole("textbox", { name: "Page name" });
    await expect(field).toBeFocused();
    await field.fill("Winter reading");
    await page.keyboard.press("Enter");
    await expect(treeItem(page, "Winter reading")).toBeVisible();
    await expect(pageTitle(page)).toHaveValue("Winter reading");
    await expect(
      tabs(page).getByRole("button", { name: "Winter reading", exact: true }),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/Winter%20reading$/);
  });
});

test("pages reorder and nest by drag and drop", async ({ page, step }) => {
  await step("dragging a page below another moves it there", async () => {
    await openApp(page);
    const target = treeItem(page, "Reading list");
    const box = await target.boundingBox();
    expect(box).not.toBeNull();
    await treeItem(page, "Welcome").dragTo(target, {
      targetPosition: { x: 40, y: (box?.height ?? 30) - 3 },
    });
    await expect
      .poll(() => treeNames(page))
      .toEqual(["Garden", "Reading list", "Welcome"]);
  });

  await step("dropping on the middle of a page puts it inside", async () => {
    const target = treeItem(page, "Garden");
    const box = await target.boundingBox();
    await treeItem(page, "Reading list").dragTo(target, {
      targetPosition: { x: 40, y: (box?.height ?? 30) / 2 },
    });
    await expect
      .poll(() => treeNames(page))
      .toEqual([
        "Garden",
        "beds.svg",
        "Planting plan",
        "Reading list",
        "Welcome",
      ]);
    await expect(treeItem(page, "Reading list")).toHaveAttribute(
      "aria-level",
      "2",
    );
  });

  await step("a page cannot be dropped inside its own child", async () => {
    await treeItem(page, "Garden").dragTo(treeItem(page, "Planting plan"));
    await expect
      .poll(() => treeNames(page))
      .toEqual([
        "Garden",
        "beds.svg",
        "Planting plan",
        "Reading list",
        "Welcome",
      ]);
  });
});

test("new pages, favorites, Move to, trash and restore", async ({
  page,
  step,
}) => {
  await step(
    "New page opens an untitled page with its title ready to type",
    async () => {
      await openApp(page);
      await page.evaluate(() => {
        document.body.dataset.loadedOnce = "yes";
      });
      await page.getByRole("button", { name: "New page", exact: true }).click();
      await expect(pageTitle(page)).toBeFocused();
      await expect(pageTitle(page)).toHaveValue("Untitled");
      await page.keyboard.type("Seed swap");
      await page.keyboard.press("Enter");
      await expect(treeItem(page, "Seed swap")).toHaveAttribute(
        "aria-current",
        "page",
      );
      await expect(page.locator("body")).toHaveAttribute(
        "data-loaded-once",
        "yes",
      );
    },
  );

  await step("a page added to favorites shows at the top", async () => {
    await treeItem(page, "Garden").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Add to favorites" }).click();
    const favorites = page.getByRole("region", { name: "Favorites" });
    await expect(
      favorites.getByRole("button", { name: "Garden" }),
    ).toBeVisible();
    await favorites.getByRole("button", { name: "Garden" }).click();
    await expect(pageTitle(page)).toHaveValue("Garden");
    await expectAccessible(page);
  });

  await step("Move to puts a page inside another", async () => {
    await treeItem(page, "Seed swap").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Move to…" }).click();
    const dialog = page.getByRole("dialog", { name: "Move Seed swap" });
    await expect(
      dialog.getByRole("button", { name: "Top level" }),
    ).toBeDisabled();
    await dialog
      .getByRole("textbox", { name: "Find a destination" })
      .fill("gard");
    await expectAccessible(page);
    await dialog.getByRole("button", { name: "Garden" }).click();
    await expect(dialog).toBeHidden();
    await expect(treeItem(page, "Seed swap")).toHaveAttribute(
      "aria-level",
      "2",
    );
  });

  await step("Move to trash removes the page and closes its tab", async () => {
    await treeItem(page, "Reading list").click();
    await treeItem(page, "Reading list").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Move to trash" }).click();
    await expect(treeItem(page, "Reading list")).toBeHidden();
    await expect(
      tabs(page).getByRole("button", { name: "Reading list", exact: true }),
    ).toBeHidden();
  });

  await step("the trash lists it and Restore brings it back", async () => {
    await page.getByRole("button", { name: "Trash", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Trash" });
    await expect(dialog.getByText("Reading list.md")).toBeVisible();
    await expectAccessible(page);
    await dialog.getByRole("button", { name: "Restore Reading list" }).click();
    await expect(dialog.getByText("Trash is empty.")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(treeItem(page, "Reading list")).toBeVisible();
  });
});

test("a page lists its child pages and files, and files open in a viewer", async ({
  page,
  step,
}) => {
  await step("the Garden page shows its pages, then its files", async () => {
    await openApp(page, "/Garden");
    const files = page.getByRole("region", { name: "Files" });
    await expect(
      page.getByRole("region", { name: "Pages" }).getByRole("button"),
    ).toHaveText(["Planting plan"]);
    await expect(files.getByRole("button")).toHaveText(["beds.svg"]);
  });

  await step("a file opens in a viewer", async () => {
    await page
      .getByRole("region", { name: "Files" })
      .getByRole("button", { name: "beds.svg" })
      .click();
    const viewer = page.getByRole("dialog", { name: "beds.svg" });
    await expect(viewer.getByRole("img", { name: "beds.svg" })).toBeVisible();
    await expectAccessible(page);
    await viewer.getByRole("button", { name: "Close" }).click();
    await expect(viewer).toBeHidden();
  });

  await step("a child page opens in a new tab", async () => {
    await page
      .getByRole("region", { name: "Pages" })
      .getByRole("button", { name: "Planting plan" })
      .click();
    await expect(pageTitle(page)).toHaveValue("Planting plan");
    await expect(tabs(page).getByRole("listitem")).toHaveCount(2);
  });
});
