import assert from "node:assert/strict";
import { test } from "node:test";
import { history, undo } from "prosemirror-history";
import { Schema } from "prosemirror-model";
import { EditorState } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import "../testing/dom";
import { replaceText } from "./replaceText";

const schema = new Schema({
  nodes: {
    doc: { content: "paragraph+" },
    paragraph: { content: "text*", toDOM: () => ["p", 0] },
    text: {},
  },
});

test("a replacement beside someone's own typing is an undo step of its own", () => {
  const view = new EditorView(document.createElement("main"), {
    state: EditorState.create({
      doc: schema.node("doc", null, [
        schema.node("paragraph", null, [schema.text("due")]),
      ]),
      plugins: [history()],
    }),
  });
  const text = () => view.state.doc.textContent;
  view.dispatch(view.state.tr.insertText("!", 4));
  replaceText(view, 1, "due!", "done!?");
  view.dispatch(view.state.tr.insertText("…", 7));
  assert.equal(text(), "done!?…");
  const steps = [];
  while (undo(view.state, view.dispatch.bind(view))) steps.push(text());
  assert.deepEqual(steps, ["done!?", "due!", "due"]);
  view.destroy();
});
