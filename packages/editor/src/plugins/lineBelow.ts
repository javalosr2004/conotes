import { schema } from "@conotes/core";
import { Plugin, Selection, TextSelection } from "prosemirror-state";
import type { Command, EditorState, Transaction } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";

const continuedByTyping = new Set([
  "paragraph",
  "heading",
  "bullet_list",
  "ordered_list",
  "blockquote",
]);

function withLineAt(state: EditorState, pos: number): Transaction {
  const tr = state.tr.insert(pos, schema.nodes.paragraph.create());
  return tr.setSelection(TextSelection.create(tr.doc, pos + 1));
}

export function writeBelow(view: EditorView, y: number): boolean {
  const { doc } = view.state;
  const last = doc.lastChild;
  if (!view.editable || last === null || continuedByTyping.has(last.type.name))
    return false;
  const dom = view.nodeDOM(doc.content.size - last.nodeSize);
  if (!(dom instanceof Element) || y <= dom.getBoundingClientRect().bottom)
    return false;
  view.dispatch(withLineAt(view.state, doc.content.size).scrollIntoView());
  view.focus();
  return true;
}

export const lineBelowCode: Command = (state, dispatch) => {
  const { $head, empty } = state.selection;
  if (!empty || !$head.parent.type.spec.code) return false;
  if ($head.parent.textContent.includes("\n", $head.parentOffset)) return false;
  const after = $head.after();
  if (Selection.findFrom(state.doc.resolve(after), 1) !== null) return false;
  dispatch?.(withLineAt(state, after).scrollIntoView());
  return true;
};

export const lineBelowPlugin = new Plugin({
  props: {
    handleDOMEvents: {
      mousedown(view, event) {
        if (event.button !== 0 || event.target !== view.dom) return false;
        if (!writeBelow(view, event.clientY)) return false;
        event.preventDefault();
        return true;
      },
    },
  },
});
