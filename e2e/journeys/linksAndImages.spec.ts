import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import {
  caretAtEnd,
  editor,
  openApp,
  pageTitle,
  pasteText,
  selectText,
} from "../support/app";
import { installFolder } from "../support/dialogLooks";
import { expect, expectAccessible, test } from "../support/test";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);
const drawing =
  '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="300"><rect width="640" height="300" fill="#8fbf9f"/><circle cx="320" cy="150" r="80" fill="#f2c14e"/></svg>';

async function give(
  page: Page,
  kind: "paste" | "drop",
  file: { name: string; type: string; data: string },
): Promise<void> {
  await editor(page).evaluate(
    (element, { kind, file }) => {
      const data = new DataTransfer();
      data.items.add(new File([file.data], file.name, { type: file.type }));
      const options = { bubbles: true, cancelable: true };
      if (kind === "paste") {
        element.dispatchEvent(
          new ClipboardEvent("paste", { ...options, clipboardData: data }),
        );
        return;
      }
      const box = element.lastElementChild?.getBoundingClientRect();
      element.dispatchEvent(
        new DragEvent("drop", {
          ...options,
          dataTransfer: data,
          clientX: (box?.left ?? 0) + 4,
          clientY: (box?.top ?? 0) + 8,
        }),
      );
    },
    { kind, file },
  );
}

async function newParagraph(page: Page): Promise<void> {
  await caretAtEnd(page);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
}

test("a click or a tap opens a link, and the bubble edits it", async ({
  page,
  step,
}) => {
  await openApp(page, "/Reading%20list");
  await newParagraph(page);
  await pasteText(
    page,
    "See [the garden](Garden.md), [a site](https://example.com/a) and [nothing](Gone.md).",
  );
  const link = (name: string) => editor(page).getByRole("link", { name });

  await step("a web link opens in a new tab", async () => {
    await page
      .context()
      .route("https://example.com/**", (route) =>
        route.fulfill({ contentType: "text/html", body: "Site" }),
      );
    const opened = page.context().waitForEvent("page");
    await link("a site").click();
    const site = await opened;
    expect(site.url()).toBe("https://example.com/a");
    await site.close();
  });

  await step("a link to nothing says so", async () => {
    await link("nothing").click();
    await expect(page.getByText("This link goes nowhere")).toBeVisible();
    await page.getByRole("button", { name: /^Dismiss/ }).click();
  });

  await step("the link form edits the address", async () => {
    await selectText(page, "nothing");
    const bubble = page.getByRole("toolbar", { name: "Selection" });
    await bubble.getByRole("button", { name: "Link", exact: true }).click();
    const field = bubble.getByRole("textbox", { name: "Link address" });
    await expect(field).toHaveValue("Gone.md");
    await expectAccessible(page);
    await field.fill("example.com/b");
    await field.press("Enter");
    await expect(link("nothing")).toHaveAttribute(
      "href",
      "https://example.com/b",
    );
  });

  await step("a pasted address links the selected words", async () => {
    await selectText(page, "See");
    await pasteText(page, "https://example.com/see");
    await expect(link("See")).toHaveAttribute(
      "href",
      "https://example.com/see",
    );
  });

  await step("a page link opens the page here", async () => {
    await link("the garden").click();
    await expect(pageTitle(page)).toHaveText("Garden");
  });
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("a tap opens a link and Insert adds a photo", async ({ page, step }) => {
    await openApp(page, "/Reading%20list");
    await step("a photo comes from the picker", async () => {
      await newParagraph(page);
      await page.getByRole("button", { name: "Insert", exact: true }).tap();
      const chooser = page.waitForEvent("filechooser");
      await page.getByRole("menuitem", { name: "Image" }).tap();
      await (
        await chooser
      ).setFiles({
        name: "sun.svg",
        mimeType: "image/svg+xml",
        buffer: Buffer.from(drawing),
      });
      await expect(
        editor(page).getByRole("img", { name: "sun" }),
      ).toBeVisible();
    });
    await step("a tap opens the page", async () => {
      await newParagraph(page);
      await pasteText(page, "See [the garden](Garden.md).");
      await editor(page).getByRole("link", { name: "the garden" }).tap();
      await expect(pageTitle(page)).toHaveText("Garden");
    });
  });
});

test.describe("with a file the server refuses", () => {
  test.use({ allowedErrors: [/status of 400 .*Notes\.md/] });

  test("pictures and files are pasted, dropped and picked into a page", async ({
    page,
    app,
    step,
  }) => {
    await openApp(page, "/Reading%20list");
    const saved = join(app.folder, "Reading list");

    await step("a pasted picture is saved beside the page", async () => {
      await newParagraph(page);
      await page.keyboard.type("A pasted sun:");
      await page.keyboard.press("Enter");
      await give(page, "paste", {
        name: "sun.svg",
        type: "image/svg+xml",
        data: drawing,
      });
      await expect(
        editor(page).getByRole("img", { name: "sun" }),
      ).toBeVisible();
      expect(await readdir(saved)).toEqual(["sun.svg"]);
      await expectAccessible(page);
    });

    await step("a dropped file becomes a link", async () => {
      await newParagraph(page);
      await page.keyboard.type("The plan is here: ");
      await give(page, "drop", {
        name: "plan (new).csv",
        type: "text/csv",
        data: "bed,crop\n1,beans\n",
      });
      const link = editor(page).getByRole("link", { name: "plan (new).csv" });
      await expect(link).toBeVisible();
      await link.click();
      const viewer = page.getByRole("dialog");
      await expect(viewer).toBeVisible();
      await page.keyboard.press("Escape");
    });

    await step("the slash menu picks several at once", async () => {
      await newParagraph(page);
      await page.keyboard.type("/image");
      const chooser = page.waitForEvent("filechooser");
      await page.getByRole("option", { name: "Image" }).click();
      await (
        await chooser
      ).setFiles(
        ["dot.png", "dot.png"].map((name) => ({
          name,
          mimeType: "image/png",
          buffer: png,
        })),
      );
      await expect(editor(page).getByRole("img", { name: "dot" })).toHaveCount(
        2,
      );
      expect((await readdir(saved)).sort()).toEqual([
        "dot 2.png",
        "dot.png",
        "plan (new).csv",
        "sun.svg",
      ]);
      await expect
        .poll(() => readFile(join(app.folder, "Reading list.md"), "utf8"))
        .toContain("![dot](Reading%20list/dot%202.png)");
    });

    await step("a refused file says why and leaves no mark", async () => {
      await give(page, "paste", { name: "Notes.md", type: "", data: "# Hi" });
      await expect(page.getByText("Could not save Notes.md")).toBeVisible();
      await expect(page.locator(".held-place")).toHaveCount(0);
    });
  });
});

test("a plugin takes files and links before CoNotes does", async ({
  page,
  app,
}) => {
  await writeFile(join(app.folder, "Links.md"), "[home](Garden.md)\n");
  await openApp(page, "/Links");
  const folder = await mkdtemp(join(tmpdir(), "conotes-takes-"));
  await writeFile(
    join(folder, "manifest.json"),
    JSON.stringify({
      id: "takes",
      name: "Takes",
      version: "1.0.0",
      apiVersion: 1,
    }),
  );
  await writeFile(
    join(folder, "main.js"),
    `export default (app) => {
  app.editor.onLink(({ href }) => {
    app.ui.notice({ title: "Took " + href });
    return true;
  });
  app.editor.onFiles(({ files, page }) => {
    const place = app.editor.place("Working");
    app.files.save(files[0], { name: "renamed.txt", page: page.id }).then(({ href }) => {
      place.insert("[taken](" + href + ")");
    });
    return true;
  });
  app.ui.notice({ title: "Takes is ready" });
};
`,
  );
  await installFolder(page, folder);
  await page.getByText("Takes is ready").waitFor();
  await editor(page).getByRole("link", { name: "home" }).click();
  await expect(page.getByText("Took Garden.md")).toBeVisible();
  await caretAtEnd(page);
  await give(page, "paste", { name: "a.txt", type: "text/plain", data: "hi" });
  await expect(editor(page).getByRole("link", { name: "taken" })).toBeVisible();
  expect(await readdir(join(app.folder, "Links"))).toEqual(["renamed.txt"]);
});
