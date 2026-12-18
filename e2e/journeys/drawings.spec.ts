import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { editor, openApp } from "../support/app";
import { expect, test } from "../support/test";

const page = `Notes on the beds.

\`\`\`svg
<svg viewBox="0 0 120 60" onload="document.title='hacked'">
<script>document.title = "hacked"</script>
<image href="https://example.com/beacon.png" width="10" height="10"/>
<rect style="fill:url(https://example.com/paint)" x="4" y="4" width="20" height="20"/>
<foreignObject width="40" height="20"><div>outside</div></foreignObject>
<path d="M10 50 L110 10" fill="none" stroke="currentColor" stroke-width="3"/>
<text x="60" y="56" fill="currentColor">Beds</text>
</svg>
\`\`\`

\`\`\`chart
{"type":"bar","title":"Harvest","unit":"kg","data":[{"label":"May","value":3},{"label":"June","value":5}]}
\`\`\`
`;

test("drawings render in the page, cleaned, in the page's own ink", async ({
  page: browser,
  app,
  step,
}) => {
  await browser.setViewportSize({ width: 1440, height: 900 });
  const outside: string[] = [];
  await browser.route("https://example.com/**", async (route) => {
    outside.push(route.request().url());
    await route.abort();
  });
  await writeFile(join(app.folder, "Drawings.md"), page);
  await openApp(browser, "/Drawings");

  await step("the drawing is part of the page, not a frame", async () => {
    const canvas = editor(browser).locator(".svg-canvas");
    await expect(canvas).toBeVisible();
    await expect(editor(browser).locator("iframe")).toHaveCount(0);
    await expect(editor(browser).locator(".chart-bar")).toHaveCount(2);
  });

  await step("scripts, handlers and outside loads are removed", async () => {
    const kept = await editor(browser)
      .locator(".svg-canvas")
      .evaluate((host) => {
        const svg = host.shadowRoot?.querySelector("svg");
        return {
          markup: svg?.outerHTML ?? "",
          ink:
            svg === null || svg === undefined
              ? ""
              : getComputedStyle(svg).color,
          page: getComputedStyle(document.body).color,
        };
      });
    expect(kept.markup).toContain("<path");
    expect(kept.markup).not.toMatch(
      /onload|<script|example\.com|foreignObject/i,
    );
    expect(kept.ink).toBe(kept.page);
    expect(outside).toEqual([]);
    expect(await browser.title()).not.toBe("hacked");
  });
});
