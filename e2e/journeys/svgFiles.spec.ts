import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { editor, openApp } from "../support/app";
import { finalDrawing, firstDrawing } from "../support/drawingEdits";
import { bedsPath, redrawnBeds } from "../support/fakeAgent";
import { openChatPanel, sidePanel } from "../support/jobSteps";
import { screenFor } from "../support/screens";
import { expect, expectAccessible, test } from "../support/test";

const tall =
  '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="2400" viewBox="0 0 400 2400"><rect width="400" height="2400" fill="#486"/></svg>\n';
const chart =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 300"><rect width="600" height="300" fill="#234"/><polyline points="0,300 200,120 400,180 600,40" fill="none" stroke="#9cf" stroke-width="6"/></svg>\n';
const wideOnly =
  '<svg xmlns="http://www.w3.org/2000/svg" width="100%" viewBox="0 0 1200 700"><rect width="1200" height="700" fill="#335"/></svg>\n';

async function addToGarden(folder: string, lines: string): Promise<void> {
  const garden = join(folder, "Garden.md");
  await writeFile(garden, `${await readFile(garden, "utf8")}\n${lines}\n`);
}

function fileView(page: Page): Locator {
  return page.locator("dialog.file-viewer");
}

async function openFromFooter(page: Page, name: string): Promise<void> {
  await page
    .getByRole("region", { name: "Files" })
    .getByRole("button", { name, exact: true })
    .click();
  await expect(fileView(page)).toBeVisible();
}

async function shownWidth(image: Locator): Promise<number> {
  return image.evaluate((element) => element.getBoundingClientRect().width);
}

async function rectsIn(canvas: Locator): Promise<number> {
  return canvas.evaluate(
    (element) => element.shadowRoot?.querySelectorAll("rect").length ?? 0,
  );
}

for (const width of [390, 1024, 1440]) {
  test(`a tall picture opened from the page's files fits its window at ${String(width)}`, async ({
    page,
    app,
    step,
  }) => {
    await page.setViewportSize(screenFor(width));
    await writeFile(join(app.folder, "Garden", "tall.svg"), tall);
    await openApp(page, "/Garden");
    await editor(page).hover();
    await page.mouse.wheel(0, 4000);

    await step(
      "the picture fits without scrolling inside or beside",
      async () => {
        await openFromFooter(page, "tall.svg");
        const picture = fileView(page).getByRole("img", { name: "tall.svg" });
        await expect
          .poll(() =>
            picture.evaluate((image: HTMLImageElement) => image.naturalWidth),
          )
          .toBeGreaterThan(0);
        const body = fileView(page).locator(".file-body");
        const fits = () =>
          body.evaluate(
            (element) =>
              element.scrollHeight <= element.clientHeight &&
              element.scrollWidth <= element.clientWidth,
          );
        expect(await fits()).toBe(true);
        const [box, frame] = await Promise.all([
          picture.boundingBox(),
          fileView(page).boundingBox(),
        ]);
        expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(
          (frame?.y ?? 0) + (frame?.height ?? 0),
        );
        expect(
          await page.evaluate(
            () =>
              document.documentElement.scrollWidth <=
              document.documentElement.clientWidth,
          ),
        ).toBe(true);
        await expectAccessible(page);
      },
    );
  });
}

test("an agent redrawing an SVG with its own tools updates the open picture and the page live, as one file", async ({
  page,
  app,
  step,
}) => {
  await page.setViewportSize(screenFor(1440));
  await addToGarden(app.folder, "![Beds](Garden/beds.svg)");
  await openApp(page, "/Garden");
  const inline = editor(page).getByRole("img", { name: "Beds" });
  await expect
    .poll(() =>
      inline.evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBe(320);
  const firstSrc = await inline.getAttribute("src");

  await step("the agent starts and the picture is opened", async () => {
    await openChatPanel(page);
    const composer = sidePanel(page).getByRole("textbox", {
      name: /^Message/,
    });
    await composer.fill("Redraw the beds");
    await composer.press("Enter");
    await editor(page).hover();
    await page.mouse.wheel(0, 4000);
    await openFromFooter(page, "beds.svg");
  });

  const viewed = fileView(page).getByRole("img", { name: "beds.svg" });
  await step(
    "its shell write shows in the open picture and the page",
    async () => {
      for (const image of [viewed, inline]) {
        await expect
          .poll(() =>
            image.evaluate((element: HTMLImageElement) => element.naturalWidth),
          )
          .toBe(480);
      }
    },
  );

  await step("its Edit shows too, and nothing is copied", async () => {
    const redrawn = redrawnBeds.replace("#5d8f72", "#c0392b");
    await expect
      .poll(() => readFile(join(app.folder, bedsPath), "utf8"))
      .toBe(redrawn);
    const settled = await viewed.getAttribute("src");
    await expect.poll(() => inline.getAttribute("src")).toBe(settled);
    expect(settled).not.toBe(firstSrc);
    expect(
      (await readdir(join(app.folder, "Garden"))).filter((name) =>
        name.startsWith("beds"),
      ),
    ).toEqual(["beds.svg"]);
    await page.keyboard.press("Escape");
    await expect(
      page
        .getByRole("region", { name: "Files" })
        .getByRole("button", { name: /^beds/ }),
    ).toHaveCount(1);
    await expect(editor(page).locator(".image img")).toHaveCount(1);
  });
});

test.describe("a picture named before it exists", () => {
  test.use({
    allowedErrors: [
      /404 \(Not Found\) .*\/Garden\/(plot|Charts\/rainfall)\.svg$/,
    ],
  });

  test("an SVG sized only by its viewBox, written after the page names it, shows at the column's width and after a reload", async ({
    page,
    app,
    step,
  }) => {
    await page.setViewportSize(screenFor(1024));
    await openApp(page, "/Garden");
    const rainfall = editor(page).getByRole("img", { name: "Rainfall chart" });
    const plot = editor(page).getByRole("img", { name: "Plot" });

    await step("a line appended to the page file names them", async () => {
      await addToGarden(
        app.folder,
        "![Rainfall chart](Garden/Charts/rainfall.svg)\n\n![Plot](Garden/plot.svg)",
      );
      await expect(
        editor(page).locator('.image[data-state="failed"]'),
      ).toHaveCount(2);
    });

    await step(
      "the pictures arrive after the page and fill the column",
      async () => {
        await writeFile(join(app.folder, "Garden", "plot.svg"), wideOnly);
        await mkdir(join(app.folder, "Garden", "Charts"));
        await writeFile(
          join(app.folder, "Garden", "Charts", "rainfall.svg"),
          chart,
        );
        const column = await editor(page).evaluate(
          (element) => element.querySelector("p")?.clientWidth ?? 0,
        );
        for (const image of [rainfall, plot]) {
          await expect
            .poll(() => shownWidth(image))
            .toBeGreaterThan(column - 2);
        }
      },
    );

    await step("they still show after a reload", async () => {
      await page.reload();
      await expect(editor(page)).toBeVisible();
      for (const image of [rainfall, plot]) {
        await expect.poll(() => shownWidth(image)).toBeGreaterThan(100);
        const height = await image.evaluate(
          (element) => element.getBoundingClientRect().height,
        );
        expect(height).toBeGreaterThan(50);
      }
    });
  });
});

test.describe("a drawing written into a page", () => {
  test("a drawing an agent writes into a page shows live in the page and its chat, with no file", async ({
    page,
    app,
    step,
  }) => {
    await page.setViewportSize(screenFor(1440));
    await openApp(page, "/Garden");
    await openChatPanel(page);
    const composer = sidePanel(page).getByRole("textbox", { name: /^Message/ });
    await composer.fill("Draw the beds in the page");
    await composer.press("Enter");
    const inChat = sidePanel(page).locator(".edit-card .svg-canvas");
    const inPage = editor(page).locator(".drawn-block .svg-canvas");

    await step("the drawing grows in the chat as one drawing", async () => {
      await expect(inChat).toHaveCount(1);
      await inChat.evaluate((canvas) => {
        canvas.setAttribute("data-first", "");
      });
      await expect.poll(() => rectsIn(inChat)).toBe(3);
      await expect(inChat).toHaveAttribute("data-first", "");
    });

    await step("and in the page", async () => {
      await expect.poll(() => rectsIn(inPage)).toBe(3);
      const box = await inPage.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThan(100);
      expect(box?.height ?? 0).toBeLessThan(700);
    });

    await step(
      "the turn ends with the drawing in the page file only",
      async () => {
        await expect(sidePanel(page).getByText("Drew the beds.")).toBeVisible();
        await expect
          .poll(() => readFile(join(app.folder, "Garden.md"), "utf8"))
          .toContain(
            '<rect x="205" y="10" width="90" height="80" fill="#a8844c"/>',
          );
        expect(
          (await readdir(join(app.folder, "Garden"))).filter((name) =>
            name.endsWith(".svg"),
          ),
        ).toEqual(["beds.svg"]);
      },
    );
  });

  test("a drawing an agent changes in place redraws live and stays one drawing", async ({
    page,
    app,
    step,
  }) => {
    await page.setViewportSize(screenFor(1440));
    await addToGarden(app.folder, `\`\`\`svg\n${firstDrawing}\n\`\`\``);
    await openApp(page, "/Garden");
    await openChatPanel(page);
    const panel = sidePanel(page);
    await panel
      .getByRole("button", { name: "Fake agent", exact: true })
      .click();
    await page.getByRole("menuitemcheckbox", { name: "Fake claude" }).click();
    const composer = panel.getByRole("textbox", { name: /^Message/ });
    await composer.fill("Turn the pond into beds");
    await composer.press("Enter");
    const live = editor(page).locator(".agent-preview .svg-canvas");
    const visible = editor(page).locator(".svg-canvas:visible");

    await step("the new drawing grows in place of the old one", async () => {
      const partlyDrawn = async (): Promise<boolean> =>
        [1, 2].includes(await rectsIn(live.first()));
      await expect.poll(partlyDrawn, { intervals: [50] }).toBe(true);
      await expect(visible).toHaveCount(1);
    });

    await step("quick edits leave one drawing with all of them", async () => {
      await expect(panel.getByText("Painted two beds.")).toBeVisible();
      await expect(live).toHaveCount(0);
      await expect(visible).toHaveCount(1);
      await expect
        .poll(async () => {
          const text = await readFile(join(app.folder, "Garden.md"), "utf8");
          return text.match(/<svg[\s\S]*?<\/svg>/g);
        })
        .toEqual([finalDrawing]);
    });
  });
});
