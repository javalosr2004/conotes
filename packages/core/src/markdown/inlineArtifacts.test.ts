import assert from "node:assert/strict";
import { test } from "node:test";
import { artifactsShownInline } from "./inlineArtifacts";
import { readPage, writePage } from "./pageFile";

function upgraded(file: string): string | null {
  const source = readPage(file);
  const shown = artifactsShownInline(source.markdown.doc);
  return shown === null ? null : writePage(source, shown);
}

test("artifact links from before inline embeds show inline, nothing else moves", () => {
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
    "![Beds](beds.svg)",
    "",
    "[A page](Other.md)",
    "",
  ].join("\n");
  const after = upgraded(before);
  assert.equal(
    after,
    before
      .replace("[Rainfall](rainfall.html)", "![Rainfall](rainfall.html)")
      .replace("- [Layout](layout.svg)", "- ![Layout](layout.svg)"),
  );
  const doc = readPage(after).markdown.doc;
  assert.equal(doc.child(1).attrs.inline, true);
  assert.equal(
    doc.child(2).firstChild?.firstChild?.firstChild?.type.name,
    "image",
  );
  assert.equal(upgraded(after), null);
  assert.equal(upgraded("Just text.\n"), null);
});
