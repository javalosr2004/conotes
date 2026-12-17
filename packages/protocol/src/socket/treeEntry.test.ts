import assert from "node:assert/strict";
import { test } from "node:test";
import { pageIconSchema, treeEntrySchema } from "./treeEntry";

const accepted = ["🚀", "🗺️", "👍🏽", "👩‍👩‍👧‍👦", "🇯🇵", "🏴󠁧󠁢󠁳󠁣󠁴󠁿", "1️⃣", "❤️", "✅"];
const refused = [
  "",
  "a",
  "1",
  "#",
  "rocket",
  "🚀🚀",
  "🚀 ",
  " 🚀",
  "🚀a",
  "é",
  "ab",
];

for (const icon of accepted) {
  test(`${icon} is a page icon`, () => {
    assert.equal(pageIconSchema.safeParse(icon).success, true);
  });
}

for (const icon of refused) {
  test(`${JSON.stringify(icon)} is not a page icon`, () => {
    assert.equal(pageIconSchema.safeParse(icon).success, false);
  });
}

test("a tree entry carries an emoji icon and refuses text", () => {
  const entry = { path: "Plan.md", id: null, title: "Plan", kind: "page" };
  assert.equal(
    treeEntrySchema.safeParse({ ...entry, icon: "🚀" }).success,
    true,
  );
  assert.equal(
    treeEntrySchema.safeParse({ ...entry, icon: "go" }).success,
    false,
  );
});
