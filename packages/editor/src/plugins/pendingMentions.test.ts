import assert from "node:assert/strict";
import { test } from "node:test";
import { mentionHref, mentionRange, schema } from "@conotes/core";
import type { MentionTarget } from "@conotes/core";
import { redo, undo } from "prosemirror-history";
import { TextSelection } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import {
  docOf,
  mountView,
  paragraph,
  pressKey,
  typeText,
} from "../testing/dom";
import { pendingMentions, waitToSend } from "./pendingMentions";

const codex: MentionTarget = { kind: "agent", id: "codex" };

function mentioning(target: MentionTarget = codex): {
  view: EditorView;
  sent: string[];
} {
  const sent: string[] = [];
  const view = mountView(docOf(paragraph("Intro"), paragraph("")), 8, (id) =>
    sent.push(id),
  );
  const href = mentionHref(target, "m1");
  const at = view.state.doc.child(0).nodeSize + 1;
  const tr = view.state.tr.insert(at, [
    schema.text("@Codex", [schema.marks.link.create({ href })]),
    schema.text(" "),
  ]);
  tr.setSelection(TextSelection.create(tr.doc, at + 7));
  view.dispatch(waitToSend(tr, href));
  return { view, sent };
}

function hint(view: EditorView): string | null {
  return view.dom.querySelector(".mention-hint")?.textContent ?? null;
}

function run(view: EditorView, command: typeof undo): void {
  command(view.state, (tr) => {
    view.dispatch(tr);
  });
}

test("a mention of an agent waits while the request is typed", () => {
  const { view, sent } = mentioning();
  typeText(view, "tidy this table");
  assert.deepEqual(sent, []);
  assert.equal(pendingMentions(view.state).length, 1);
  assert.equal(hint(view), "↵ to send to Codex");
  assert.ok(view.dom.querySelector(".mention-pending"));
  assert.equal(view.state.doc.child(1).textContent, "@Codex tidy this table");
});

test("Enter at the end of the block sends it once and adds no line", () => {
  const { view, sent } = mentioning();
  typeText(view, "tidy this table");
  assert.equal(pressKey(view, "Enter"), true);
  assert.deepEqual(sent, ["m1"]);
  assert.equal(view.state.doc.childCount, 2);
  assert.equal(hint(view), null);
  pressKey(view, "Enter");
  assert.equal(view.state.doc.childCount, 3);
  assert.deepEqual(sent, ["m1"]);
});

test("moving the caret out of the block sends it", () => {
  const { view, sent } = mentioning();
  typeText(view, "tidy this table");
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, 2)),
  );
  assert.deepEqual(sent, ["m1"]);
  view.dispatch(
    view.state.tr.setSelection(
      TextSelection.create(view.state.doc, view.state.doc.content.size - 1),
    ),
  );
  assert.deepEqual(sent, ["m1"]);
});

test("the editor losing focus sends it", () => {
  const { view, sent } = mentioning();
  typeText(view, "tidy");
  view.dom.dispatchEvent(new window.FocusEvent("blur"));
  assert.deepEqual(sent, ["m1"]);
});

test("Escape cancels it and nothing sends later", () => {
  const { view, sent } = mentioning();
  typeText(view, "never mind");
  assert.equal(pressKey(view, "Escape"), true);
  assert.equal(hint(view), null);
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, 2)),
  );
  assert.deepEqual(sent, []);
});

test("deleting the mention cancels it", () => {
  const { view, sent } = mentioning();
  const range = mentionRange(view.state.doc, "m1");
  assert.ok(range);
  view.dispatch(view.state.tr.delete(range.from, range.to));
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, 2)),
  );
  assert.deepEqual(sent, []);
  assert.equal(pendingMentions(view.state).length, 0);
});

test("undo and redo never send it again", () => {
  const { view, sent } = mentioning();
  typeText(view, "go");
  pressKey(view, "Enter");
  for (let round = 0; round < 3; round += 1) {
    run(view, undo);
    run(view, redo);
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 2)),
    );
  }
  assert.deepEqual(sent, ["m1"]);
});

test("a mention of a person is not held back", () => {
  const { view, sent } = mentioning({ kind: "person", id: "ana" });
  assert.equal(pendingMentions(view.state).length, 0);
  assert.equal(hint(view), null);
  pressKey(view, "Enter");
  assert.equal(view.state.doc.childCount, 3);
  assert.deepEqual(sent, []);
});
