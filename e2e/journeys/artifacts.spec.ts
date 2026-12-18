import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { openApp, treeItem } from "../support/app";
import { expect, test } from "../support/test";

const chart = `<!doctype html>
<p id="out">Waiting</p>
<script>
  document.getElementById("out").textContent = "Script ran";
</script>
`;

test("an HTML artifact runs its own script, walled off from the app", async ({
  page,
  app,
  step,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await writeFile(join(app.folder, "Chart.html"), chart);

  await step("opening the artifact runs its script", async () => {
    await openApp(page, "/Garden");
    await treeItem(page, "Chart.html").click();
    const frame = page.frameLocator('iframe[title="Chart.html"]');
    await expect(frame.getByText("Script ran")).toBeVisible();
  });

  await step("the script cannot reach the app or its cookies", async () => {
    const frame = page
      .frames()
      .find((each) => new URL(each.url()).pathname.endsWith("Chart.html"));
    expect(frame).toBeDefined();
    const origin = await frame?.evaluate(() => window.origin);
    expect(origin).toBe("null");
    const cookies = await frame?.evaluate(() => {
      try {
        return document.cookie;
      } catch {
        return "blocked";
      }
    });
    expect(cookies).toBe("blocked");
  });
});
