import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMarkdown } from "../markdown/parse.hot";
import { anchorOf, findAnchor, findText, objectMark } from "./anchorText";

test("markdown that spans blocks finds the text of all of them", () => {
  const { doc } = parseMarkdown(
    "## Q1\n\n- Ship the **editor**.\n\nThen the chat.\n\nLater.\n",
  );
  const range = findText(doc, "- Ship the **editor**.\n\nThen the chat.");
  assert.ok(range);
  assert.equal(
    doc.textBetween(range.from, range.to, "\n"),
    "Ship the editor.\nThen the chat.",
  );
});

test("markdown that matches nowhere as a whole falls back to its first line", () => {
  const { doc } = parseMarkdown("Ship the editor.\n\nThen the chat.\n");
  const range = findText(doc, "Ship the editor.\n\nThen comments.");
  assert.ok(range);
  assert.equal(doc.textBetween(range.from, range.to), "Ship the editor.");
});

function blockRange(
  doc: ReturnType<typeof parseMarkdown>["doc"],
  first: number,
  last: number,
): { from: number; to: number } {
  let from = 0;
  for (let index = 0; index < first; index += 1) {
    from += doc.child(index).nodeSize;
  }
  let to = from;
  for (let index = first; index <= last; index += 1) {
    to += doc.child(index).nodeSize;
  }
  return { from, to };
}

test("a whole artifact block is anchored and found again after edits around it", () => {
  const { doc } = parseMarkdown(
    "Before the chart.\n\n[Rainfall](rainfall.html)\n\nAfter it.\n",
  );
  const anchor = anchorOf(doc, blockRange(doc, 1, 1));
  assert.deepEqual(anchor, {
    quote: objectMark,
    before: "Before the chart.\n",
    after: "\nAfter it.",
  });
  const edited = parseMarkdown(
    "A new first line.\n\nBefore the chart.\n\n[Rainfall](rainfall.html)\n\nAfter it.\n",
  ).doc;
  assert.ok(anchor);
  const range = findAnchor(edited, anchor);
  assert.deepEqual(range, blockRange(edited, 2, 2));
  assert.ok(range);
  assert.equal(edited.nodeAt(range.from)?.type.name, "artifact");
});

test("several whole blocks anchor all their text", () => {
  const { doc } = parseMarkdown(
    "## Q1\n\nShip the editor.\n\nThen the chat.\n",
  );
  const anchor = anchorOf(doc, blockRange(doc, 1, 2));
  assert.ok(anchor);
  assert.equal(anchor.quote, "Ship the editor.\nThen the chat.");
  assert.equal(anchor.before, "Q1\n");
  const edited = parseMarkdown(
    "## First quarter\n\nShip the editor.\n\nThen the chat.\n",
  ).doc;
  const range = findAnchor(edited, anchor);
  assert.ok(range);
  assert.equal(
    edited.textBetween(range.from, range.to, "\n"),
    "Ship the editor.\nThen the chat.",
  );
});

test("an image in a line is anchored by its own mark", () => {
  const { doc } = parseMarkdown("Look: ![North](north.png) here.\n");
  const at = 7;
  assert.equal(doc.nodeAt(at)?.type.name, "image");
  assert.equal(anchorOf(doc, { from: at, to: at + 1 })?.quote, objectMark);
});

test("a range with nothing to quote has no anchor", () => {
  const { doc } = parseMarkdown("One.\n\n---\n\nTwo.\n");
  assert.equal(anchorOf(doc, { from: 0, to: 0 }), null);
  assert.equal(anchorOf(doc, { from: 5, to: 6 }), null);
  assert.equal(anchorOf(doc, blockRange(doc, 1, 1))?.quote, objectMark);
});

test("an agent quoting the Markdown it reads finds links, emphasis and embedded blocks", () => {
  const { doc } = parseMarkdown(
    "# Plan\n\nRead the [budget](Budget.md) *first*.\n\n![Chart](chart.html)\n\nAfter the chart.\n",
  );
  const sentence = findText(doc, "Read the [budget](Budget.md) *first*.");
  assert.ok(sentence);
  assert.equal(
    doc.textBetween(sentence.from, sentence.to),
    "Read the budget first.",
  );
  const chart = findText(doc, "![Chart](chart.html)");
  assert.ok(chart);
  assert.equal(doc.nodeAt(chart.from)?.type.name, "artifact");
  assert.equal(chart.to - chart.from, 1);
  const across = findText(doc, "![Chart](chart.html)\n\nAfter the chart.");
  assert.ok(across);
  assert.deepEqual(
    findAnchor(
      doc,
      anchorOf(doc, across) ?? { quote: "", before: "", after: "" },
    ),
    across,
  );
});
