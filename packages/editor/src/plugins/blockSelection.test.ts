import assert from "node:assert/strict";
import { test } from "node:test";
import { undo } from "prosemirror-history";
import { TextSelection } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { docOf, mountView, n, paragraph, pressKey } from "../testing/dom";
import { BlockSelection } from "./blockSelection";

function texts(view: EditorView): string[] {
  const all: string[] = [];
  view.state.doc.forEach((child) => all.push(child.textContent));
  return all;
}

function chosen(view: EditorView): string[] {
  const { selection } = view.state;
  assert.ok(selection instanceof BlockSelection);
  const all: string[] = [];
  selection.content().content.forEach((child) => all.push(child.textContent));
  return all;
}

function fourParagraphs(): EditorView {
  return mountView(
    docOf(
      paragraph("one"),
      paragraph("two"),
      paragraph("three"),
      paragraph("four"),
    ),
    7,
  );
}

test("Escape selects the block, Shift-arrows grow it, Backspace removes it", () => {
  const view = fourParagraphs();
  assert.equal(pressKey(view, "Escape"), true);
  assert.deepEqual(chosen(view), ["two"]);
  assert.equal(pressKey(view, "ArrowDown", true), true);
  assert.deepEqual(chosen(view), ["two", "three"]);
  assert.equal(pressKey(view, "ArrowUp", true), true);
  assert.equal(pressKey(view, "ArrowUp", true), true);
  assert.deepEqual(chosen(view), ["one", "two"]);
  assert.equal(
    view.dom.querySelectorAll(".block-selected").length,
    2,
    "each chosen block is highlighted whole",
  );
  assert.equal(pressKey(view, "Backspace"), true);
  assert.deepEqual(texts(view), ["three", "four"]);
  undo(view.state, view.dispatch);
  assert.deepEqual(texts(view), ["one", "two", "three", "four"]);
});

test("removing every block leaves an empty paragraph to type in", () => {
  const view = fourParagraphs();
  pressKey(view, "Escape");
  for (let count = 0; count < 4; count += 1) pressKey(view, "ArrowDown", true);
  pressKey(view, "ArrowUp", true);
  pressKey(view, "ArrowUp", true);
  pressKey(view, "ArrowUp", true);
  pressKey(view, "ArrowUp", true);
  pressKey(view, "ArrowUp", true);
  assert.deepEqual(chosen(view), ["one", "two"]);
  for (let count = 0; count < 3; count += 1) pressKey(view, "ArrowDown", true);
  assert.deepEqual(chosen(view), ["two", "three", "four"]);
  pressKey(view, "Delete");
  assert.deepEqual(texts(view), ["one"]);
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, 2)),
  );
  pressKey(view, "Escape");
  pressKey(view, "Delete");
  assert.equal(view.state.doc.childCount, 1);
  assert.equal(view.state.doc.child(0).type, n.paragraph);
});

test("Escape in a list item selects only that item", () => {
  const item = (text: string) => n.list_item.create(null, paragraph(text));
  const view = mountView(
    docOf(n.bullet_list.create(null, [item("a"), item("b"), item("c")])),
    8,
  );
  pressKey(view, "Escape");
  assert.deepEqual(chosen(view), ["b"]);
  pressKey(view, "ArrowDown", true);
  assert.deepEqual(chosen(view), ["bc"]);
  assert.equal(view.dom.querySelectorAll("li.block-selected").length, 2);
  pressKey(view, "Backspace");
  assert.equal(view.state.doc.child(0).childCount, 1);
  assert.equal(view.state.doc.child(0).textContent, "a");
});

test("a pointer selection that crosses blocks becomes a block selection", () => {
  const view = fourParagraphs();
  view.dispatch(
    view.state.tr
      .setSelection(TextSelection.create(view.state.doc, 7, 13))
      .setMeta("pointer", true),
  );
  assert.deepEqual(chosen(view), ["two", "three"]);
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, 2, 13)),
  );
  assert.ok(view.state.selection instanceof TextSelection);
});

test("a second Escape clears the block selection and leaves the editor", () => {
  const view = fourParagraphs();
  pressKey(view, "Escape");
  let blurred = false;
  view.dom.blur = () => {
    blurred = true;
  };
  assert.equal(pressKey(view, "Escape"), true);
  assert.ok(blurred);
  assert.ok(view.state.selection instanceof TextSelection);
  assert.equal(view.dom.querySelectorAll(".block-selected").length, 0);
});

test("a block selection survives a remote edit elsewhere", () => {
  const view = fourParagraphs();
  pressKey(view, "Escape");
  view.dispatch(view.state.tr.insertText("zero ", 1));
  assert.deepEqual(chosen(view), ["two"]);
});
