import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMarkdown } from "@conotes/core";
import { AllSelection, TextSelection } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { mountView, pressKey } from "../testing/dom";
import { BlockSelection } from "../plugins/blockSelection";

const mod = /Mac|iP(hone|[oa]d)/.test(navigator.platform)
  ? { metaKey: true }
  : { ctrlKey: true };

function selectAll(view: EditorView): boolean {
  return pressKey(view, "a", false, mod);
}

function caretIn(markdown: string, text: string): EditorView {
  const { doc } = parseMarkdown(markdown);
  let at = -1;
  doc.descendants((node, pos) => {
    const index = node.isText ? (node.text?.indexOf(text) ?? -1) : -1;
    if (at === -1 && index !== -1) at = pos + index + 1;
  });
  return mountView(doc, at);
}

function selectedText(view: EditorView): string {
  const { from, to } = view.state.selection;
  return view.state.doc.textBetween(from, to, "\n");
}

test("the first press selects the block's text and the second the page", () => {
  const view = caretIn("One line.\n\nShip the editor.\n\nLast.\n", "editor");
  assert.equal(selectAll(view), true);
  assert.ok(view.state.selection instanceof TextSelection);
  assert.equal(selectedText(view), "Ship the editor.");
  assert.equal(selectAll(view), true);
  assert.ok(view.state.selection instanceof AllSelection);
  assert.equal(selectAll(view), true);
  assert.ok(view.state.selection instanceof AllSelection);
});

test("in a list item the first press keeps to that item", () => {
  const view = caretIn("- First\n- Second item\n- Third\n", "Second");
  selectAll(view);
  assert.equal(selectedText(view), "Second item");
  selectAll(view);
  assert.ok(view.state.selection instanceof AllSelection);
});

test("in a table the cell comes first, then the whole table, then the page", () => {
  const view = caretIn(
    "Above.\n\n| Bed | Crop |\n| --- | ---- |\n| A   | Peas |\n\nBelow.\n",
    "Peas",
  );
  selectAll(view);
  assert.equal(selectedText(view), "Peas");
  selectAll(view);
  const { selection } = view.state;
  assert.ok(selection instanceof BlockSelection);
  assert.equal(view.state.doc.nodeAt(selection.from)?.type.name, "table");
  assert.equal(view.dom.querySelectorAll(".block-selected").length, 1);
  selectAll(view);
  assert.ok(view.state.selection instanceof AllSelection);
});

test("in a code block the code comes first, then the block, then the page", () => {
  const view = caretIn(
    "Above.\n\n```js\nconst a = 1;\nconst b = 2;\n```\n\nBelow.\n",
    "b = 2",
  );
  selectAll(view);
  assert.equal(selectedText(view), "const a = 1;\nconst b = 2;");
  selectAll(view);
  const { selection } = view.state;
  assert.ok(selection instanceof BlockSelection);
  assert.equal(view.state.doc.nodeAt(selection.from)?.type.name, "code_block");
  selectAll(view);
  assert.ok(view.state.selection instanceof AllSelection);
});

test("a chosen block goes straight to the page", () => {
  const view = caretIn("One.\n\nTwo.\n", "Two");
  pressKey(view, "Escape");
  assert.ok(view.state.selection instanceof BlockSelection);
  selectAll(view);
  assert.ok(view.state.selection instanceof AllSelection);
});
