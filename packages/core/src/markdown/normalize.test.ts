import assert from "node:assert/strict";
import { test } from "node:test";
import type { Node } from "prosemirror-model";
import { schema } from "../schema/schema";
import { normalizeDoc } from "./normalize";
import { parseMarkdown } from "./parse.hot";
import { serializeDoc } from "./pageFile";

const { nodes, marks } = schema;

function doc(...blocks: Node[]): Node {
  return schema.topNodeType.create(null, blocks);
}

test("the code mark drops every other mark but a link", () => {
  const text = schema.text("x", [
    marks.strong.create(),
    marks.code.create(),
    marks.link.create({ href: "a.md" }),
  ]);
  const result = normalizeDoc(doc(nodes.paragraph.create(null, text)));
  assert.deepEqual(
    result.firstChild?.firstChild?.marks.map((mark) => mark.type.name).sort(),
    ["code", "link"],
  );
});

test("code text keeps no newline and a paragraph keeps no trailing break", () => {
  const content = [
    schema.text("a\nb", [marks.code.create()]),
    nodes.hard_break.create(),
  ];
  const result = normalizeDoc(doc(nodes.paragraph.create(null, content)));
  assert.equal(result.firstChild?.childCount, 1);
  assert.equal(result.textContent, "a b");
});

test("a task item needs a paragraph first", () => {
  const item = nodes.list_item.create(
    { checked: true },
    nodes.horizontal_rule.create(),
  );
  const result = normalizeDoc(doc(nodes.bullet_list.create(null, item)));
  assert.equal(result.firstChild?.firstChild?.attrs.checked, null);
});

test("a chart or svg code block becomes the matching block, unless the chart is invalid", () => {
  const svg = nodes.code_block.create(
    { language: "svg" },
    schema.text("<svg/>"),
  );
  const spec = '{"data":[],"unit":"","title":"t","type":"line"}';
  const chart = nodes.code_block.create(
    { language: "chart" },
    schema.text(spec),
  );
  const broken = nodes.code_block.create(
    { language: "chart" },
    schema.text("{"),
  );
  const result = normalizeDoc(doc(svg, chart, broken));
  assert.deepEqual(
    [
      result.child(0).type.name,
      result.child(1).type.name,
      result.child(2).type.name,
    ],
    ["svg", "chart", "code_block"],
  );
  const chartSpec: unknown = result.child(1).attrs.spec;
  assert.deepEqual(
    typeof chartSpec === "object" && chartSpec !== null
      ? Object.keys(chartSpec)
      : [],
    ["type", "title", "unit", "data"],
  );
});

test("table rows are padded to the widest row", () => {
  const cell = (text: string) =>
    nodes.table_cell.create(null, schema.text(text));
  const table = nodes.table.create(null, [
    nodes.table_row.create(null, [cell("a")]),
    nodes.table_row.create(null, [cell("b"), cell("c")]),
  ]);
  const result = normalizeDoc(doc(table)).child(0);
  assert.deepEqual(
    [
      result.child(0).childCount,
      result.child(1).childCount,
      result.child(0).child(0).type.name,
    ],
    [2, 2, "table_header"],
  );
});

test("empty paragraphs between blocks are dropped, but a container keeps one", () => {
  const empty = nodes.paragraph.create();
  const result = normalizeDoc(
    doc(empty, nodes.blockquote.create(null, empty), empty),
  );
  assert.equal(result.toString(), "doc(blockquote(paragraph))");
});

test("inputs the review found now read and write back", () => {
  const cases = [
    "foo\\\nbar\n===",
    "**a** b",
    "*a **b***",
    "a ![b](c.png) [d](e.md)",
    "**[a](b.md)**",
    "` a `",
    "# \\#",
    "# a \\\\\\#",
    "a\\\n\n",
    "<details>\n<summary>T</summary>\n\n- x\n\n</details>",
  ];
  for (const markdown of cases) {
    const parsed = parseMarkdown(markdown).doc;
    assert.ok(parseMarkdown(serializeDoc(parsed)).doc.eq(parsed), markdown);
  }
});

test("spaces at the edges of a line are not part of the saved text", () => {
  const strong = marks.strong.create();
  const paragraph = nodes.paragraph.create(null, [
    schema.text("  Tea "),
    schema.text("time  ", [strong]),
    nodes.hard_break.create(),
    schema.text("\tnext\t"),
  ]);
  const cell = (text: string) =>
    nodes.table_cell.create(null, schema.text(text));
  const table = nodes.table.create(null, [
    nodes.table_row.create(null, [
      nodes.table_header.create(null, schema.text(" head ")),
    ]),
    nodes.table_row.create(null, [cell(" body ")]),
  ]);
  const heading = nodes.heading.create({ level: 2 }, schema.text("Title "));
  const code = nodes.paragraph.create(null, [
    schema.text("run ", [marks.code.create()]),
  ]);
  const result = normalizeDoc(doc(paragraph, table, heading, code));
  const markdown = serializeDoc(result);
  assert.doesNotMatch(markdown, /&#/);
  assert.equal(result.child(0).textContent, "Tea timenext");
  assert.equal(result.child(1).textContent, "headbody");
  assert.equal(result.child(2).textContent, "Title");
  assert.equal(result.child(3).textContent, "run ");
  assert.ok(parseMarkdown(markdown).doc.eq(result));
});

test("an artifact written as an image shows inline, as a link it is a card", () => {
  const cases: [string, string, boolean | null][] = [
    ["![Rainfall](rainfall.html)\n", "artifact", true],
    ["![Layout](Sketches/layout.svg)\n", "paragraph", null],
    ["[Schedule](schedule.html)\n", "artifact", false],
    ["[Layout](layout.svg)\n", "artifact", false],
    ["![North bed](north.png)\n", "paragraph", null],
    ['![Rainfall](rainfall.html "Rain")\n', "paragraph", null],
    ["See ![Rainfall](rainfall.html) here.\n", "paragraph", null],
  ];
  for (const [markdown, type, inline] of cases) {
    const parsed = parseMarkdown(markdown).doc;
    const block = parsed.firstChild;
    assert.equal(block?.type.name, type, markdown);
    if (inline !== null) assert.equal(block.attrs.inline, inline, markdown);
    assert.equal(serializeDoc(parsed), markdown, markdown);
    assert.ok(normalizeDoc(parsed).eq(parsed), markdown);
  }
});

test("a paragraph holding only an image of an artifact becomes the inline artifact", () => {
  const image = nodes.image.create({ src: "rainfall.html", alt: "Rainfall" });
  const result = normalizeDoc(doc(nodes.paragraph.create(null, image)));
  assert.equal(result.firstChild?.type.name, "artifact");
  assert.equal(result.firstChild.attrs.inline, true);
  assert.equal(result.firstChild.attrs.title, "Rainfall");
  const card = normalizeDoc(
    doc(nodes.artifact.create({ href: "a.html", title: "A", inline: false })),
  );
  assert.equal(card.firstChild?.attrs.inline, false);
  const svg = normalizeDoc(
    doc(nodes.artifact.create({ href: "b.svg", title: "B", inline: true })),
  );
  assert.equal(serializeDoc(svg), "![B](b.svg)\n");
});
