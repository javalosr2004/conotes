import { Plugin } from "prosemirror-state";
import type { EditorState } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";

export const emptyPageHint = "Start writing, or type / for blocks";
export const emptyLineHint = "Type / for blocks";

function hintDecoration(state: EditorState): Decoration | null {
  const { doc, selection } = state;
  const only = doc.childCount === 1 ? doc.firstChild : null;
  if (only?.type.name === "paragraph" && only.content.size === 0) {
    return Decoration.node(0, only.nodeSize, {
      class: "is-hint",
      "data-hint": emptyPageHint,
    });
  }
  const { $from, empty } = selection;
  const parent = $from.parent;
  if (!empty || parent.type.name !== "paragraph" || parent.content.size > 0) {
    return null;
  }
  if ($from.depth !== 1) return null;
  const start = $from.before();
  return Decoration.node(start, start + parent.nodeSize, {
    class: "is-hint",
    "data-hint": emptyLineHint,
  });
}

export const placeholderPlugin = new Plugin({
  props: {
    decorations(state) {
      const hint = hintDecoration(state);
      return hint === null ? null : DecorationSet.create(state.doc, [hint]);
    },
  },
});
