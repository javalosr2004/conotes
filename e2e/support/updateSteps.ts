import type { Page } from "@playwright/test";

const running = "0.2.0";
export const newest = "0.3.0";

export async function serveUpdates(
  page: Page,
): Promise<{ publish: () => void }> {
  let published = false;
  let known = false;
  await page.route("**/api/server/update*", async (route) => {
    if (route.request().url().endsWith("?fresh")) known = published;
    await route.fulfill({
      json: known
        ? { state: "available", running, latest: newest }
        : { state: "current", running },
    });
  });
  return {
    publish: () => {
      published = true;
    },
  };
}
