import { test as base, expect } from "@playwright/test";
import type { Browser, Page } from "@playwright/test";
import { startTeam } from "./startTeam";
import type { Team } from "./startTeam";

export { expect };

export const teamTest = base.extend<{ team: Team; people: People }>({
  // eslint-disable-next-line no-empty-pattern
  team: async ({}, use) => {
    const team = await startTeam();
    await use(team);
    await team.close();
  },
  people: async ({ browser }, use) => {
    const people = new People(browser);
    await use(people);
    await people.closeAll();
  },
});

export class People {
  private readonly opened: { page: Page; errors: string[] }[] = [];

  constructor(private readonly browser: Browser) {}

  async open(width: number, height: number): Promise<Page> {
    const context = await this.browser.newContext({
      viewport: { width, height },
      colorScheme: "dark",
      locale: "en-US",
      timezoneId: "UTC",
    });
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    page.on("pageerror", (error) => {
      errors.push(error.message);
    });
    this.opened.push({ page, errors });
    return page;
  }

  async closeAll(): Promise<void> {
    for (const { page, errors } of this.opened) {
      expect(errors, "console errors").toEqual([]);
      await page.context().close();
    }
  }
}
