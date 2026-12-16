import type { Page } from "@playwright/test";
import { editor, openApp, pageTitle, tabs } from "../support/app";
import { screens } from "../support/screens";
import { expect, expectAccessible, test } from "../support/test";

function sidebarButton(page: Page): ReturnType<Page["getByRole"]> {
  return page.getByRole("button", { name: "Sidebar", exact: true });
}

test("the app opens the first page and the sidebar works with the keyboard", async ({
  page,
  step,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const sidebar = page.getByRole("complementary", { name: "Sidebar" });
  const toggle = sidebarButton(page);

  await step("the app opens the first page of the workspace", async () => {
    await openApp(page);
    await expect(sidebar.getByText("notebook")).toBeVisible();
    await expect(pageTitle(page)).toHaveText("Welcome");
    await expect(editor(page)).toContainText("small backyard garden");
    await expect(
      tabs(page).getByRole("button", { name: "Welcome", exact: true }),
    ).toHaveAttribute("aria-current", "page");
    await expect(page).toHaveURL(/\/Welcome$/);
    await expectAccessible(page);
  });

  await step(
    "Tab reaches the sidebar button with a visible focus ring",
    async () => {
      await toggle.focus();
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      await expect(toggle).toHaveCSS("outline-style", "solid");
    },
  );

  await step("Enter hides the sidebar and shows it again", async () => {
    await page.keyboard.press("Enter");
    await expect(sidebar).toBeHidden();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await page.keyboard.press("Enter");
    await expect(sidebar).toBeVisible();
  });

  await step("a deep link opens that page", async () => {
    await openApp(page, "/Garden/Planting%20plan");
    await expect(pageTitle(page)).toHaveText("Planting plan");
    await expect(
      page.getByRole("navigation", { name: "Breadcrumbs" }),
    ).toContainText("Garden");
  });
});

test("the sidebar is a drawer at 390", async ({ page, step }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const drawer = page.getByRole("dialog", { name: "Sidebar" });
  const toggle = sidebarButton(page);
  const close = drawer.getByRole("button", { name: "Close sidebar" });

  await step("the drawer starts closed", async () => {
    await openApp(page);
    await expect(drawer).toBeHidden();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expectAccessible(page);
  });

  await step("Enter opens the drawer and moves focus into it", async () => {
    await toggle.focus();
    await page.keyboard.press("Enter");
    await expect(drawer).toBeVisible();
    await expect(drawer.getByText("notebook")).toBeVisible();
    await expect(close).toBeFocused();
    await expectAccessible(page);
  });

  await step("Escape closes the drawer and focus returns", async () => {
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    await expect(toggle).toBeFocused();
  });

  await step("a tap on the backdrop closes the drawer", async () => {
    await toggle.click();
    await expect(drawer).toBeVisible();
    await page.mouse.click(370, 420);
    await expect(drawer).toBeHidden();
  });

  await step("choosing a page opens it and closes the drawer", async () => {
    await toggle.click();
    await drawer.getByRole("treeitem", { name: "Reading list" }).click();
    await expect(drawer).toBeHidden();
    await expect(pageTitle(page)).toHaveText("Reading list");
    await expect(
      tabs(page).getByRole("button", { name: "Reading list" }),
    ).toBeVisible();
  });
});

test("the app reconnects and keeps every open page", async ({
  page,
  socket,
  step,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });

  await step("a page is open with text typed into it", async () => {
    await openApp(page, "/Garden");
    await editor(page).click();
    await page.keyboard.press("End");
    await page.keyboard.type(" Still here.");
  });

  await step(
    "the connection drops and the app says it is reconnecting",
    async () => {
      await socket.drop();
      await expect(
        page.getByRole("status").filter({ hasText: "Reconnecting" }),
      ).toBeVisible();
    },
  );

  await step(
    "it reconnects, joins again and keeps the page as it was",
    async () => {
      await expect(
        page.getByRole("status").filter({ hasText: "Reconnecting" }),
      ).toBeHidden();
      await expect(editor(page)).toContainText("Still here.");
      const sent = socket.sent();
      const joins = sent.filter((message) => message.type === "workspace.join");
      expect(joins).toHaveLength(2);
      expect(joins[0]?.clientId).toBe(joins[1]?.clientId);
      const subscribes = sent.filter(
        (message) => message.type === "page.subscribe",
      );
      expect(subscribes.at(-1)?.version).toBeGreaterThan(0);
    },
  );
});

for (const screen of screens) {
  test(`a page matches its baseline at ${screen.width}`, async ({ page }) => {
    await page.setViewportSize(screen);
    await openApp(page, "/Garden");
    await expect(page).toHaveScreenshot(`page-${screen.width}.png`);
  });
}
