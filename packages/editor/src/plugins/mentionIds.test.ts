import assert from "node:assert/strict";
import { test } from "node:test";
import { mentionsInDoc, parseMarkdown } from "@conotes/core";
import { splitBlock } from "prosemirror-commands";
import { history, redo, undo } from "prosemirror-history";
import { EditorState, TextSelection } from "prosemirror-state";
import type { Command } from "prosemirror-state";

function ids(state: EditorState): (string | null)[] {
  return mentionsInDoc(state.doc).map((mention) => mention.id);
}

function after(state: EditorState, command: Command): EditorState {
  let next = state;
  assert.equal(
    command(state, (tr) => {
      next = state.apply(tr);
    }),
    true,
  );
  return next;
}

test("a mention keeps its one id through Enter, undo and redo", () => {
  let state = EditorState.create({
    doc: parseMarkdown("Ask [@Codex](mention:agent/codex#m1) now\n").doc,
    plugins: [history()],
  });
  state = state.apply(
    state.tr.setSelection(TextSelection.create(state.doc, 8)),
  );
  state = after(state, splitBlock);
  assert.deepEqual(ids(state), ["m1", "m1"]);
  state = after(state, undo);
  assert.deepEqual(ids(state), ["m1"]);
  state = state.apply(state.tr.delete(5, 11));
  assert.deepEqual(ids(state), []);
  state = after(state, undo);
  assert.deepEqual(ids(state), ["m1"]);
  state = after(state, redo);
  assert.deepEqual(ids(state), []);
});
