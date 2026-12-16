import { editor, openApp, selectText } from "../support/app";
import { screenFor } from "../support/screens";
import { expect, test } from "../support/test";

for (const width of [390, 1440]) {
  test(`the selection bubble sits above the first line at ${width}`, async ({
    page,
    step,
  }) => {
    await page.setViewportSize(screenFor(width));
    const bubble = page.getByRole("toolbar", { name: "Selection" });

    await step("selecting words in the first paragraph", async () => {
      await openApp(page, "/Garden");
      await selectText(page, "raised beds");
      await expect(bubble).toBeVisible();
      const bar = await bubble.boundingBox();
      const line = await editor(page)
        .getByText("Three raised beds")
        .boundingBox();
      expect(bar).not.toBeNull();
      expect(line).not.toBeNull();
      expect((bar?.y ?? 0) + (bar?.height ?? 0)).toBeLessThanOrEqual(
        line?.y ?? 0,
      );
    });
  });
}
