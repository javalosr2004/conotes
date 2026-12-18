import { dirname, join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { test as base, expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { fileSlug } from "./evidence";
import { tapSocket } from "./socketTap";
import type { SocketTap } from "./socketTap";
import { startApp } from "./startApp";
import type { App } from "./startApp";

export { expect };

export type Step = (name: string, body: () => Promise<void>) => Promise<void>;

export const test = base.extend<{
  fixture: string;
  agents: "fake" | "to set up";
  allowedErrors: readonly RegExp[];
  app: App;
  socket: SocketTap;
  step: Step;
}>({
  fixture: ["notebook", { option: true }],
  agents: ["fake", { option: true }],
  allowedErrors: [[], { option: true }],
  app: async ({ fixture, agents }, use) => {
    const app = await startApp(fixture, {}, agents);
    await use(app);
    await app.close();
  },
  baseURL: async ({ app }, use) => {
    await use(`${app.url}/`);
  },
  context: async ({ context, app }, use) => {
    const page = await context.newPage();
    await page.goto(app.link);
    await page.waitForFunction(
      () => localStorage.getItem("conotes:local-key") !== null,
    );
    await page.close();
    await use(context);
  },
  socket: async ({ page }, use) => {
    await use(await tapSocket(page));
  },
  page: async ({ page, allowedErrors }, use) => {
    const errors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") {
        errors.push(`${message.text()} ${message.location().url}`.trim());
      }
    });
    page.on("pageerror", (error) => {
      errors.push(error.message);
    });
    await use(page);
    expect(
      errors.filter(
        (error) => !allowedErrors.some((allowed) => allowed.test(error)),
      ),
      "console errors",
    ).toEqual([]);
  },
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
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter(
          (animation) => animation.effect?.getTiming().iterations !== Infinity,
        )
        .map((animation) => animation.finished.catch(() => undefined)),
    ),
  );
  const results = await new AxeBuilder({ page })
    .options({ preload: false })
    .analyze();
  const serious = results.violations.filter(
    (violation) =>
      violation.impact === "serious" || violation.impact === "critical",
  );
  expect(
    serious.map((violation) => `${violation.id}: ${violation.help}`),
    "serious accessibility violations",
  ).toEqual([]);
}
