import { anchorOf } from "@conotes/core";
import type { CommentAnchor } from "@conotes/protocol";
import type { EditorState } from "prosemirror-state";

export function selectionAnchor(state: EditorState): CommentAnchor | null {
  const { from, to, empty } = state.selection;
  return empty ? null : anchorOf(state.doc, { from, to });
}
