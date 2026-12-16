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
