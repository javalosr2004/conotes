import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import { Fragment, Node } from "prosemirror-model";
import { schema } from "../schema/schema";
import { readPage, serializeDoc, writeMarkdown, writePage } from "./pageFile";
import { parseMarkdown } from "./parse.hot";
import { normalizeBlock, normalizeDoc } from "./normalize";
import { blockArbitrary, docArbitrary, typesIn } from "./testing/docArbitrary";
import { markdownArbitrary } from "./testing/markdownArbitrary";

const runs = { numRuns: 400 };

function describe(doc: Node): string {
  return JSON.stringify(doc.toJSON());
}

test("writing a file that was read gives back the same bytes", () => {
  fc.assert(
    fc.property(markdownArbitrary, (file) => {
      const page = readPage(file);
      assert.equal(writePage(page, page.markdown.doc), file);
    }),
    runs,
  );
});

test("a document rebuilt from JSON writes back the same bytes", () => {
  fc.assert(
    fc.property(markdownArbitrary, (file) => {
      const page = readPage(file);
      const rebuilt = Node.fromJSON(schema, page.markdown.doc.toJSON());
      assert.equal(writePage(page, rebuilt), file);
    }),
    runs,
  );
});

test("every block of a read file maps to one source range", () => {
  fc.assert(
    fc.property(markdownArbitrary, (body) => {
      const source = parseMarkdown(body);
      assert.equal(source.blocks.length, source.doc.childCount);
      const rebuilt =
        source.leading +
        source.blocks
          .map(
            (block, index) =>
              (index > 0 ? (source.gaps[index - 1] ?? "") : "") + block.text,
          )
          .join("") +
        source.trailing;
      assert.equal(rebuilt, body);
    }),
    runs,
  );
});

test("the parser produces normalized documents", () => {
  fc.assert(
    fc.property(markdownArbitrary, (body) => {
      const doc = parseMarkdown(body).doc;
      assert.ok(normalizeDoc(doc).eq(doc), describe(doc));
    }),
    runs,
  );
});

test("every normalized document survives serialize then parse", () => {
  fc.assert(
    fc.property(docArbitrary, (generated) => {
      const doc = normalizeDoc(generated);
      const markdown = serializeDoc(doc);
      const reread = parseMarkdown(markdown).doc;
      assert.ok(
        reread.eq(doc),
        `${markdown}\n${describe(doc)}\n${describe(reread)}`,
      );
    }),
    { numRuns: 1500 },
  );
});

test("normalizing twice changes nothing", () => {
  fc.assert(
    fc.property(docArbitrary, (generated) => {
      const once = normalizeDoc(generated);
      assert.ok(normalizeDoc(once).eq(once));
    }),
    runs,
  );
});

test("the canonical form of any file reads back as the same document", () => {
  fc.assert(
    fc.property(markdownArbitrary, (body) => {
      const doc = parseMarkdown(body).doc;
      const markdown = serializeDoc(doc);
      assert.ok(
        parseMarkdown(markdown).doc.eq(doc),
        `${JSON.stringify(body)}\n${JSON.stringify(markdown)}`,
      );
    }),
    runs,
  );
});

function assertReplacingKeepsPrefix(
  body: string,
  index: number,
  block: Node,
): void {
  const source = parseMarkdown(body);
  const doc = source.doc.copy(source.doc.content.replaceChild(index, block));
  const written = writeMarkdown(source, doc);
  const reread = parseMarkdown(written).doc;
  assert.ok(
    reread.eq(doc),
    `${JSON.stringify(body)}\n${JSON.stringify(written)}`,
  );
  let prefix = source.leading;
  for (let i = 0; i < index; i += 1) {
    prefix +=
      (i > 0 ? (source.gaps[i - 1] ?? "") : "") +
      (source.blocks[i]?.text ?? "");
  }
  assert.ok(
    written.startsWith(index === 0 ? "" : prefix),
    JSON.stringify({ body, written }),
  );
}

test("replacing one block keeps every block before it byte for byte", () => {
  fc.assert(
    fc.property(
      markdownArbitrary,
      blockArbitrary(2),
      fc.nat(),
      (body, replacement, at) => {
        fc.pre(!body.includes("]:"));
        const block = normalizeBlock(replacement);
        if (block === null) return;
        const index = at % parseMarkdown(body).doc.childCount;
        assertReplacingKeepsPrefix(body, index, block);
      },
    ),
    runs,
  );
});

function assertDeletingReadsBack(body: string, at: number): void {
  const source = parseMarkdown(body);
  const index = at % source.doc.childCount;
  const children: Node[] = [];
  source.doc.forEach((child, _offset, position) => {
    if (position !== index) children.push(child);
  });
  const doc = source.doc.copy(Fragment.from(children));
  const written = writeMarkdown(source, doc);
  assert.ok(
    parseMarkdown(written).doc.eq(normalizeDoc(doc)),
    JSON.stringify({ body, written }),
  );
}

test("deleting one block reads back as the document without it", () => {
  fc.assert(
    fc.property(markdownArbitrary, fc.nat(), (body, at) => {
      fc.pre(!body.includes("]:"));
      assertDeletingReadsBack(body, at);
    }),
    runs,
  );
});

test("the generator covers every node and mark in the schema", () => {
  const nodes = new Set<string>();
  const marks = new Set<string>();
  for (const doc of fc.sample(docArbitrary, { numRuns: 2000, seed: 7 })) {
    const found = typesIn(doc);
    for (const name of found.nodes) nodes.add(name);
    for (const name of found.marks) marks.add(name);
  }
  assert.deepEqual([...nodes].sort(), Object.keys(schema.nodes).sort());
  assert.deepEqual([...marks].sort(), Object.keys(schema.marks).sort());
});

test("known tricky inputs round-trip and never throw", () => {
  const files = [
    "",
    "   \n\n",
    "foo\\\nbar\n===",
    "<details>\n<summary></summary>\n\n</details>",
    "- \n-\n",
    "> [!NOTE]\n",
    "| a |\n| - |\n| 1 | 2 |",
    "```chart\nnot json\n```",
    "* a\n\n- b",
    "\v",
    "<!-- c\n\n\n",
    "[a][ref]\n\n[ref]: https://x.com\\&#32; '&amp;'",
    "[a b](<x.md?q=\\&amp;>)",
    "[a](<x y\\\\&b>)",
    "> <!-- c\n>\n> \n",
    "a\v\\\n\vb",
    "  2) \n 1. <em></em><kbd>",
    "1. &#32;</div>\n3) ",
    "word<!--\n***<!-- c -->\n\ufeff---\nid: 4\n---",
    "**word<strong>\nword**\n<em>\f</em>",
    "***<em>\n\ufeff*",
    "~~~\t~~``",
  ];
  for (const file of files) {
    const page = readPage(file);
    assert.equal(writePage(page, page.markdown.doc), file);
    assert.ok(
      parseMarkdown(serializeDoc(page.markdown.doc)).doc.eq(page.markdown.doc),
      file,
    );
  }
  const { nodes } = schema;
  const emptyNestedList = nodes.ordered_list.create(
    null,
    nodes.list_item.create(
      null,
      nodes.bullet_list.create(
        null,
        nodes.list_item.create(null, nodes.paragraph.create()),
      ),
    ),
  );
  assertReplacingKeepsPrefix(
    "word\n   * word\n\n\n    word",
    0,
    emptyNestedList,
  );
  assertDeletingReadsBack("1. ```\n\n\n\n<!-- c", 1);
  assertDeletingReadsBack(
    " 1. ````\n\n- [ ] \n<details>\n<summary>More</summary>\n\nInside\n\n</details>",
    1,
  );
  assertDeletingReadsBack("+ word\n\nfoo\\\nbar\n===\n  &#32;", 1);
  assert.equal(
    writeMarkdown(
      null,
      schema.topNodeType.create(null, schema.nodes.paragraph.create()),
    ),
    "",
  );
});
