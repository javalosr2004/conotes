import assert from "node:assert/strict";
import { test } from "node:test";
import { linkedPath } from "./fileUrl";
import { fileHref, fileName } from "./saveFile";

test("file names lose what a path or a link cannot hold", () => {
  assert.equal(fileName("../a/b:c?.png"), "a b c.png");
  assert.equal(fileName(".env"), "env");
  assert.equal(fileName("  "), "file");
  assert.equal(fileName(`${"x".repeat(300)}.png`).length, 124);
});

test("a link to a saved file leads back to it", () => {
  for (const [page, path] of [
    ["Garden.md", "Garden/a (1) & b.png"],
    ["Home/Garden.md", "Home/Garden/é.png"],
    ["Home/Garden.md", "Other/x.png"],
  ] as const) {
    const folder = page.split("/").slice(0, -1).join("/");
    assert.equal(linkedPath(folder, fileHref(page, path)), path);
  }
});
