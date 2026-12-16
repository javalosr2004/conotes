import { dirname, join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { test as base, expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { fileSlug } from "./evidence";
import { startFakeServer } from "./fakeServer";
import type { FakeServer } from "./fakeServer";
import { startApp } from "./startApp";
import type { App } from "./startApp";

export { expect };

export type Step = (name: string, body: () => Promise<void>) => Promise<void>;

export const fixtureFolder = (fixture: string): string =>
  join(import.meta.dirname, "..", "fixtures", fixture);

export const test = base.extend<
  { step: Step; server: FakeServer },
  { fixture: string; app: App }
>({
  fixture: ["notebook", { scope: "worker", option: true }],
  app: [
    async ({ fixture }, use) => {
      const app = await startApp(fixture);
      await use(app);
      await app.close();
    },
    { scope: "worker" },
  ],
  baseURL: async ({ app }, use) => {
    await use(app.url);
  },
  page: async ({ page }, use) => {
    const errors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    page.on("pageerror", (error) => {
      errors.push(error.message);
    });
    await use(page);
    expect(errors, "console errors").toEqual([]);
  },
  server: [
    async ({ page, fixture }, use) => {
      const server = await startFakeServer(page, fixtureFolder(fixture));
      await use(server);
      expect(server.problems, "protocol problems").toEqual([]);
    },
    { auto: true },
  ],
  step: async ({ page }, use, testInfo) => {
    const folder = join(
      dirname(testInfo.project.outputDir),
      "steps",
      fileSlug(testInfo.titlePath.slice(1).join(" ")),
    );
    let count = 0;
    await use(async (name, body) => {
      await base.step(name, body);
      count += 1;
      const file = `${String(count).padStart(2, "0")}-${fileSlug(name)}.png`;
      const path = join(folder, file);
      await page.screenshot({ path, animations: "disabled" });
      await testInfo.attach(name, { path, contentType: "image/png" });
    });
  },
});

export async function expectAccessible(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).analyze();
  const serious = results.violations.filter(
    (violation) =>
      violation.impact === "serious" || violation.impact === "critical",
  );
  expect(
    serious.map((violation) => `${violation.id}: ${violation.help}`),
    "serious accessibility violations",
  ).toEqual([]);
}
