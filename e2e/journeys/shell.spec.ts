import type { Page } from "@playwright/test";
import { screens } from "../support/screens";
import { expect, expectAccessible, test } from "../support/test";

function sidebarButton(page: Page): ReturnType<Page["getByRole"]> {
  return page.getByRole("button", { name: "Sidebar", exact: true });
}

async function openShell(page: Page): Promise<void> {
  await page.goto("/");
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

test("the app opens to the shell and the sidebar works with the keyboard", async ({
  page,
  step,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const sidebar = page.getByRole("complementary", { name: "Sidebar" });
  const toggle = sidebarButton(page);

  await step("the app opens to the shell", async () => {
    await openShell(page);
    await expect(sidebar.getByText("Workspace")).toBeVisible();
    await expect(
      sidebar.getByRole("navigation", { name: "Pages" }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("main")
        .getByRole("heading", { level: 1, name: "Untitled" }),
    ).toBeVisible();
    await expectAccessible(page);
  });

  await step(
    "Tab reaches the sidebar button with a visible focus ring",
    async () => {
      await page.keyboard.press("Tab");
      await expect(toggle).toBeFocused();
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      await expect(toggle).toHaveCSS("outline-style", "solid");
    },
  );

  await step("Enter hides the sidebar", async () => {
    await page.keyboard.press("Enter");
    await expect(sidebar).toBeHidden();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(toggle).toBeFocused();
  });

  await step("Enter shows the sidebar again", async () => {
    await page.keyboard.press("Enter");
    await expect(sidebar).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
  });
});

test("the sidebar is a drawer at 390", async ({ page, step }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const drawer = page.getByRole("dialog", { name: "Sidebar" });
  const toggle = sidebarButton(page);
  const close = drawer.getByRole("button", { name: "Close sidebar" });

  await step("the drawer starts closed", async () => {
    await openShell(page);
    await expect(drawer).toBeHidden();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expectAccessible(page);
  });

  await step("Enter opens the drawer and moves focus into it", async () => {
    await page.keyboard.press("Tab");
    await expect(toggle).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(drawer).toBeVisible();
    await expect(drawer.getByText("Workspace")).toBeVisible();
    await expect(close).toBeFocused();
    await expectAccessible(page);
  });

  await step("Escape closes the drawer and focus returns", async () => {
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(toggle).toBeFocused();
  });

  await step("a tap on the backdrop closes the drawer", async () => {
    await toggle.click();
    await expect(drawer).toBeVisible();
    await page.mouse.click(370, 420);
    await expect(drawer).toBeHidden();
  });

  await step("the close button closes the drawer", async () => {
    await toggle.click();
    await expect(close).toBeVisible();
    await close.click();
    await expect(drawer).toBeHidden();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
  });
});

for (const screen of screens) {
  test(`the shell matches its baseline at ${screen.width}`, async ({
    page,
  }) => {
    await page.setViewportSize(screen);
    await openShell(page);
    await expect(page).toHaveScreenshot(`shell-${screen.width}.png`);
  });
}
