import assert from "node:assert/strict";
import { test } from "node:test";
import { showArtifactsInline } from "./inlineArtifacts";
import { readPage } from "./pageFile";

test("artifact links from before inline embeds become embeds, nothing else moves", () => {
  const before = [
    "---",
    "id: 3b0c7c8e-3c55-4c3e-9d0c-6b2b1c8a9f10",
    "---",
    "Notes  with *odd*   spacing.",
    "",
    "[Rainfall](rainfall.html)",
    "",
    "- [Layout](layout.svg)",
    "",
    "[A page](Other.md)",
    "",
  ].join("\n");
  const after = showArtifactsInline(before);
  assert.equal(
    after,
    before
      .replace("[Rainfall](rainfall.html)", "![Rainfall](rainfall.html)")
      .replace("- [Layout](layout.svg)", "- ![Layout](layout.svg)"),
  );
  assert.ok(after);
  assert.equal(readPage(after).markdown.doc.child(1).attrs.inline, true);
  assert.equal(showArtifactsInline(after), null);
  assert.equal(showArtifactsInline("Just text.\n"), null);
});
