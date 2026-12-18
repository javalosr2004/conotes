import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMarkdown, schema } from "@conotes/core";
import { TextSelection } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { isToggleOpen } from "../nodes/toggle/toggle";
import { slashTrigger } from "../plugins/textTriggers";
import {
  docOf,
  mountView,
  n,
  paragraph,
  pressKey,
  typeText,
} from "../testing/dom";
import { editorCommands, headingsOf, snapshotOf } from "./editorCommands";
import type { EditorCommand } from "./editorCommands";
import { setLink } from "./marks";

function run(view: EditorView, command: EditorCommand): boolean {
  return editorCommands[command](view.state, (tr) => {
    view.dispatch(tr);
  });
}

function select(view: EditorView, from: number, to = from): void {
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)),
  );
}

test("block commands turn the current line into each block kind", () => {
  const view = mountView(docOf(paragraph("line")), 2);
  run(view, "heading2");
  assert.equal(view.state.doc.firstChild?.attrs.level, 2);
  assert.equal(snapshotOf(view.state, []).block, "heading2");
  run(view, "paragraph");
  run(view, "quote");
  assert.equal(view.state.doc.firstChild.type, n.blockquote);
  assert.equal(snapshotOf(view.state, []).block, "quote");
});

test("list commands wrap, switch kind and unwrap", () => {
  const view = mountView(docOf(paragraph("item")), 2);
  run(view, "bulletList");
  assert.equal(view.state.doc.firstChild?.type, n.bullet_list);
  run(view, "orderedList");
  assert.equal(view.state.doc.firstChild.type, n.ordered_list);
  run(view, "taskList");
  const list = view.state.doc.firstChild;
  assert.equal(list.type, n.bullet_list);
  assert.equal(list.firstChild?.attrs.checked, false);
  assert.equal(snapshotOf(view.state, []).block, "taskList");
  run(view, "taskList");
  assert.equal(view.state.doc.firstChild.type, n.paragraph);
});

test("a divider on an empty line replaces it and keeps a line to write on", () => {
  const view = mountView(docOf(paragraph("a"), paragraph()), 4);
  run(view, "divider");
  const kinds: string[] = [];
  view.state.doc.forEach((child) => kinds.push(child.type.name));
  assert.deepEqual(kinds, ["paragraph", "horizontal_rule", "paragraph"]);
  assert.equal(view.state.selection.$from.parent.type, n.paragraph);
});

test("a table starts with a header row and the caret in its first cell", () => {
  const view = mountView(docOf(paragraph()), 1);
  run(view, "table");
  const table = view.state.doc.firstChild;
  assert.equal(table?.type, n.table);
  assert.equal(table.firstChild?.firstChild?.type, n.table_header);
  assert.equal(view.state.selection.$from.parent.type, n.table_header);
  assert.equal(run(view, "addRowAfter"), true);
  assert.equal(view.state.doc.firstChild?.childCount, 4);
});

test("mark commands toggle marks and the snapshot reports them", () => {
  const view = mountView(docOf(paragraph("hello world")), 1);
  select(view, 1, 6);
  run(view, "bold");
  run(view, "italic");
  assert.deepEqual(snapshotOf(view.state, []).marks, ["bold", "italic"]);
  run(view, "bold");
  assert.deepEqual(snapshotOf(view.state, []).marks, ["italic"]);
});

test("a fully selected link is the selection's link", () => {
  const { doc } = parseMarkdown("See [the garden](Garden.md) now");
  const view = mountView(doc);
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, 5, 15)),
  );
  assert.equal(snapshotOf(view.state, []).link, "Garden.md");
});

test("a link is set on the selection and changed or removed from the caret", () => {
  const view = mountView(docOf(paragraph("see docs here")), 1);
  select(view, 5, 9);
  setLink("Docs.md")(view.state, (tr) => {
    view.dispatch(tr);
  });
  select(view, 6);
  assert.equal(snapshotOf(view.state, []).link, "Docs.md");
  setLink("Other.md")(view.state, (tr) => {
    view.dispatch(tr);
  });
  select(view, 6);
  assert.equal(snapshotOf(view.state, []).link, "Other.md");
  setLink(null)(view.state, (tr) => {
    view.dispatch(tr);
  });
  assert.equal(snapshotOf(view.state, []).link, null);
  assert.equal(view.state.doc.textContent, "see docs here");
});

test("a toggle opens with the line as its summary, and Enter writes inside it", () => {
  const view = mountView(docOf(paragraph("Details")), 3);
  run(view, "toggle");
  const toggle = view.state.doc.firstChild;
  assert.equal(toggle?.type, n.toggle);
  assert.equal(toggle.firstChild?.textContent, "Details");
  assert.equal(isToggleOpen(view.state, 0), true);
  assert.equal(pressKey(view, "Enter"), true);
  assert.equal(view.state.selection.$from.parent.type, n.paragraph);
  assert.equal(view.state.selection.$from.node(1).type, n.toggle);
});

test("Backspace at the start of a summary unwraps the toggle", () => {
  const toggle = n.toggle.create(null, [
    n.toggle_summary.create(null, schema.text("Title")),
    paragraph("body"),
  ]);
  const view = mountView(docOf(toggle), 2);
  assert.equal(pressKey(view, "Backspace"), true);
  const kinds: string[] = [];
  view.state.doc.forEach((child) => kinds.push(child.textContent));
  assert.deepEqual(kinds, ["Title", "body"]);
});

test("a closed toggle opens when the caret moves into its body", () => {
  const toggle = n.toggle.create(null, [
    n.toggle_summary.create(null, schema.text("Title")),
    paragraph("body"),
  ]);
  const view = mountView(docOf(toggle), 2);
  assert.equal(isToggleOpen(view.state, 0), false);
  select(view, 10);
  assert.equal(isToggleOpen(view.state, 0), true);
});

test("a slash at the start of a line opens the slash trigger with its query", () => {
  const view = mountView(docOf(paragraph()), 1);
  typeText(view, "/head");
  assert.deepEqual(slashTrigger(view.state), { from: 1, to: 6, query: "head" });
  assert.deepEqual(snapshotOf(view.state, []).slash, { query: "head" });
  assert.equal(pressKey(view, "Escape"), true);
  assert.equal(slashTrigger(view.state), null);
});

test("a slash inside a word does not open the trigger", () => {
  const view = mountView(docOf(paragraph()), 1);
  typeText(view, "and/or");
  assert.equal(slashTrigger(view.state), null);
});

test("the slash trigger closes when the caret leaves it", () => {
  const view = mountView(docOf(paragraph("x"), paragraph()), 4);
  typeText(view, "/to");
  assert.notEqual(slashTrigger(view.state), null);
  select(view, 1);
  assert.equal(slashTrigger(view.state), null);
});

test("headings list their block ids, levels and text", () => {
  const doc = docOf(
    n.heading.create({ level: 1 }, schema.text("Intro")),
    paragraph("text"),
    n.heading.create({ level: 3 }, schema.text("Detail")),
  );
  const view = mountView(doc);
  assert.deepEqual(headingsOf(view.state), [
    { id: "b1", level: 1, text: "Intro" },
    { id: "b3", level: 3, text: "Detail" },
  ]);
});
