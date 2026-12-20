import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { caretAtEnd, editor, openApp } from "../support/app";
import { holdableReplies } from "../support/heldReplies";
import { expect, test } from "../support/test";

test("leaving a page warns while its last words are not saved", async ({
  page,
  app,
  step,
}) => {
  const replies = await holdableReplies(page);
  const garden = (): Promise<string> =>
    readFile(join(app.folder, "Garden.md"), "utf8");
  await openApp(page, "/Garden");
  await caretAtEnd(page);

  await step("a reload asks first and can be called off", async () => {
    replies.hold();
    await page.keyboard.type(" Beans next.");
    const asked = page.waitForEvent("dialog");
    await page.evaluate(() => {
      setTimeout(() => {
        window.location.reload();
      });
    });
    const dialog = await asked;
    expect(dialog.type()).toBe("beforeunload");
    await dialog.dismiss();
    await expect(editor(page)).toContainText("Beans next.");
    expect(await garden()).not.toContain("Beans next.");
  });

  await step("once it is saved, a reload asks nothing", async () => {
    replies.release();
    await expect.poll(garden).toContain("Beans next.");
    const dialogs: string[] = [];
    page.on("dialog", (dialog) => {
      dialogs.push(dialog.type());
      void dialog.accept();
    });
    await page.reload();
    await expect(editor(page)).toContainText("Beans next.");
    expect(dialogs).toEqual([]);
  });
});
