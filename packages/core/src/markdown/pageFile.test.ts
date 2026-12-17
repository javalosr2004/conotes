import assert from "node:assert/strict";
import { test } from "node:test";
import { Fragment, Node } from "prosemirror-model";
import { Transform } from "prosemirror-transform";
import { schema } from "../schema/schema";
import { artifactsShownInline } from "./inlineArtifacts";
import { pageBody, readPage, writePage } from "./pageFile";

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

const messyFile =
  "Setext\n===\n\n+ one\n+ two\n\n__bold__ text\n\n|a|\n|-|\n|1|\n\n*  x*\n";

function editThirdBlock(doc: Node): Node {
  let start = 0;
  doc.forEach((_child, offset, index) => {
    if (index === 2) start = offset + 1;
  });
  return new Transform(doc).insert(start, schema.text("new ")).doc;
}

function assertOnlyThirdBlockChanged(written: string): void {
  const [before, after] = messyFile.split("__bold__ text");
  assert.ok(written.startsWith(before ?? ""), written);
  assert.ok(written.endsWith(after ?? ""), written);
  assert.ok(written.includes("new **bold** text"), written);
}

test("blocks that steps leave alone keep their bytes", () => {
  const page = readPage(messyFile);
  assertOnlyThirdBlockChanged(
    writePage(page, editThirdBlock(page.markdown.doc)),
  );
});

test("blocks of a document rebuilt from JSON keep their bytes", () => {
  const page = readPage(messyFile);
  const rebuilt = Node.fromJSON(schema, page.markdown.doc.toJSON());
  assert.equal(writePage(page, rebuilt), messyFile);
  assertOnlyThirdBlockChanged(writePage(page, editThirdBlock(rebuilt)));
});

test("a page body being written shows nothing of its frontmatter", () => {
  const file = "---\nid: 1234\n---\n# Launch plan\n\nShip it.\n";
  const bodies = Array.from({ length: file.length }, (_, index) =>
    pageBody(file.slice(0, index + 1), false),
  );
  for (const [index, body] of bodies.entries()) {
    assert.ok("# Launch plan\n\nShip it.\n".startsWith(body));
    assert.ok(body.startsWith(bodies[index - 1] ?? ""));
  }
  assert.equal(pageBody(file.slice(0, 12), false), "");
  assert.equal(pageBody(file, true), "# Launch plan\n\nShip it.\n");
  assert.equal(pageBody("﻿# Plain", false), "# Plain");
  assert.equal(pageBody("--", false), "");
  assert.equal(pageBody("---\n\nA rule first", false), "");
  assert.equal(pageBody("---\n\nA rule first", true), "---\n\nA rule first");
  assert.equal(pageBody("-- not a rule", false), "-- not a rule");
});

test("a file with Windows line endings keeps them in blocks written new", () => {
  const file = "# Plan\r\n\r\nFirst.\r\n";
  const page = readPage(file);
  const doc = page.markdown.doc;
  const added = schema.nodes.bullet_list.create(null, [
    schema.nodes.list_item.create(
      null,
      schema.nodes.paragraph.create(null, schema.text("new")),
    ),
    schema.nodes.list_item.create(
      null,
      schema.nodes.paragraph.create(null, schema.text("two")),
    ),
  ]);
  const written = writePage(page, doc.copy(doc.content.addToEnd(added)));
  assert.equal(
    JSON.stringify(written),
    JSON.stringify("# Plan\r\n\r\nFirst.\r\n\r\n- new\r\n- two\r\n"),
  );
});

test("showing artifacts inline or as links changes only their marks, even in lists", () => {
  const file =
    "Intro\n\n+ one\n+ [Chart](c.html)\n   + [Deep](d.html)\n\n> [Map](m.svg)\n";
  const page = readPage(file);
  const inline = artifactsShownInline(page.markdown.doc);
  assert.ok(inline !== null);
  const shown = writePage(page, inline);
  assert.equal(
    shown,
    "Intro\n\n+ one\n+ ![Chart](c.html)\n   + ![Deep](d.html)\n\n> ![Map](m.svg)\n",
  );
  const again = readPage(shown);
  const asLinks = new Transform(again.markdown.doc);
  again.markdown.doc.descendants((node, position) => {
    if (node.type.name === "artifact") {
      asLinks.setNodeMarkup(position, null, { ...node.attrs, inline: false });
    }
  });
  assert.equal(
    writePage(again, asLinks.doc),
    "Intro\n\n+ one\n+ [Chart](c.html)\n   + [Deep](d.html)\n\n> ![Map](m.svg)\n",
  );
});
