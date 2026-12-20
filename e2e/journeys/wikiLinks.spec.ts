import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  editor,
  openApp,
  pageTitle,
  pasteText,
  selectText,
  caretAtEnd,
} from "../support/app";
import { expect, expectAccessible, test } from "../support/test";
import { wikiNotes } from "../support/wikiLooks";

test("a pasted wikilink and local embeds survive editing, reload and navigation", async ({
  app,
  page,
  step,
}) => {
  const read = () => readFile(join(app.folder, "Reading list.md"), "utf8");
  await openApp(page, "/Reading%20list");
  await step(
    "the note shows an alias, an image and one section from Garden",
    async () => {
      await wikiNotes(page);
      await expect(
        editor(page).getByRole("link", { name: "garden notes" }),
      ).toBeVisible();
      await expect(editor(page).locator(".note-embed-body")).not.toContainText(
        "tomatoes to share",
      );
      await expectAccessible(page);
    },
  );
  await step(
    "typing before the alias preserves the wiki source on disk",
    async () => {
      await selectText(page, "Start");
      await page.keyboard.type("Begin");
      await expect
        .poll(read)
        .toContain("Begin with the [[Garden|garden notes]]");
      expect(await read()).toContain("![[beds.svg|Raised beds A, B and C]]");
      expect(await read()).toContain("![[Garden#Log|From the garden log]]");
      await page.reload();
      await expect(editor(page).locator(".note-embed-body")).toContainText(
        "first peas",
      );
    },
  );
  await step(
    "one click opens the linked page and shows its backlink",
    async () => {
      await editor(page).getByRole("link", { name: "garden notes" }).click();
      await expect(pageTitle(page)).toHaveText("Garden");
      await expect(
        page.getByRole("region", { name: "Linked from" }),
      ).toContainText("Reading list");
    },
  );
});

test("typing double brackets offers pages, files and a new page", async ({
  app,
  page,
  step,
}) => {
  await openApp(page, "/Reading%20list");
  await caretAtEnd(page);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  const picker = page.getByRole("listbox", { name: "Link to a page or file" });
  await step("the picker finds a nested note", async () => {
    await page.keyboard.type("See [[Plant");
    await expect(picker.getByRole("option").first()).toContainText(
      "Planting plan",
    );
  });
  await step("pick a note and embed an image from the keyboard", async () => {
    await page.keyboard.press("Enter");
    await page.keyboard.type(" and ![[beds");
    await expect(picker.getByRole("option").first()).toContainText("beds.svg");
    await page.keyboard.press("Enter");
    await expect(
      editor(page).locator(".image[data-state=ready]"),
    ).toBeVisible();
    await expect
      .poll(() => readFile(join(app.folder, "Reading list.md"), "utf8"))
      .toContain("See [[Planting plan]] and ![[beds.svg]]");
  });
  await step("create and follow a missing page", async () => {
    await page.keyboard.type(" [[Seed exchange");
    await picker.getByRole("option", { name: /Create/ }).click();
    await expect
      .poll(() =>
        readFile(join(app.folder, "Seed exchange.md"), "utf8").catch(() => ""),
      )
      .toContain("id:");
    await editor(page).getByRole("link", { name: "Seed exchange" }).click();
    await expect(pageTitle(page)).toHaveText("Seed exchange");
  });
});

test("following a missing wikilink creates and opens its page in an existing folder", async ({
  app,
  page,
  step,
}) => {
  await openApp(page, "/Reading%20list");
  const file = join(app.folder, "Garden", "Seed library.md");
  await step("pasting a link leaves its destination uncreated", async () => {
    await caretAtEnd(page);
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await pasteText(page, "See [[Garden/Seed library#Hours|library]].");
    await expect(
      editor(page).getByRole("link", { name: "library" }),
    ).toBeVisible();
    await expect(readFile(file, "utf8")).rejects.toMatchObject({
      code: "ENOENT",
    });
  });
  await step(
    "clicking the alias opens the new page with a backlink",
    async () => {
      await editor(page).getByRole("link", { name: "library" }).click();
      await expect(pageTitle(page)).toHaveText("Seed library");
      await expect.poll(() => readFile(file, "utf8")).toContain("id:");
      await expect(
        page.getByRole("region", { name: "Linked from" }),
      ).toContainText("Reading list");
    },
  );
});
