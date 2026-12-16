import assert from "node:assert/strict";
import { test } from "node:test";
import { Fragment } from "prosemirror-model";
import type { Node } from "prosemirror-model";
import { readPage, writePage } from "./pageFile";

const nbsp = "\u00a0";

function rewritten(file: string): string {
  const page = readPage(file);
  return writePage(page, page.markdown.doc);
}

test("a line of only Unicode spaces is a paragraph with its own source", () => {
  const files = [
    `${nbsp}\n# h`,
    `${nbsp}\n***`,
    `# h\n${nbsp}\n`,
    `# h\n\n${nbsp}\n`,
    "\u3000\n# h",
    "\ufeff\n# h",
  ];
  for (const file of files) assert.equal(rewritten(file), file);
});

function withoutBlock(file: string, index: number): string {
  const page = readPage(file);
  const doc = page.markdown.doc;
  const children: Node[] = [];
  doc.forEach((child, _offset, at) => {
    if (at !== index) children.push(child);
  });
  return writePage(page, doc.copy(Fragment.from(children)));
}

test("two indented lists stay apart when the block between them goes", () => {
  for (const file of ["  - a\n\npara\n\n  - b\n", " 1. a\n\npara\n\n 1. b\n"]) {
    const written = withoutBlock(file, 1);
    assert.equal(readPage(written).markdown.doc.childCount, 2, written);
  }
});

test("a byte order mark before frontmatter keeps the frontmatter", () => {
  const file = "﻿---\nid: p1\n---\nhi\n";
  const page = readPage(file);
  assert.equal(page.frontmatter, "---\nid: p1\n---\n");
  assert.equal(page.markdown.doc.textContent, "hi");
  assert.equal(rewritten(file), file);
  assert.equal(withoutBlock(`${file}\nbye\n`, 1), file);
});
