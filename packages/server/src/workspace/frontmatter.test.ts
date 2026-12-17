import assert from "node:assert/strict";
import { test } from "node:test";
import { frontmatterField, withFrontmatterField } from "./frontmatter";

const existing = "---\nid: abc\ntitle: Old\n---\n";

for (const title of ["Cost $& more", "A $' B", "A $` B", "Pay $$5", "$1 off"]) {
  test(`a title with ${title} is written as typed`, () => {
    const once = withFrontmatterField(existing, "title", title);
    assert.equal(frontmatterField(once, "title"), title);
    assert.match(once, /^---\nid: abc\ntitle: .*\n---\n$/);
    const added = withFrontmatterField("---\nid: abc\n---\n", "title", title);
    assert.equal(frontmatterField(added, "title"), title);
  });
}

const handWritten =
  "---\r\nid: abc\r\ntags: [plan, q1]  # keep me\r\nowner: 'Ana'\r\n---\r\n";

test("setting and removing an icon keeps every other line as written", () => {
  const set = withFrontmatterField(handWritten, "icon", "🚀");
  assert.equal(
    set,
    "---\r\nid: abc\r\ntags: [plan, q1]  # keep me\r\nowner: 'Ana'\r\nicon: 🚀\r\n---\r\n",
  );
  assert.equal(frontmatterField(set, "icon"), "🚀");
  const changed = withFrontmatterField(set, "icon", "🗺️");
  assert.equal(changed, set.replace("🚀", "🗺️"));
  assert.equal(withFrontmatterField(changed, "icon", null), handWritten);
});

for (const icon of ["#️⃣", "*️⃣", "👩‍👩‍👧‍👦", "🇯🇵", "1️⃣"]) {
  test(`the icon ${icon} reads back as written`, () => {
    const once = withFrontmatterField("", "icon", icon);
    assert.equal(frontmatterField(once, "icon"), icon);
  });
}

test("an icon that YAML would misread is quoted", () => {
  assert.equal(
    withFrontmatterField("", "icon", "#️⃣"),
    '---\nicon: "#️⃣"\n---\n',
  );
});
