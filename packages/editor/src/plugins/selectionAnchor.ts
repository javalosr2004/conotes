import { anchorContextLength } from "@conotes/protocol";
import type { CommentAnchor } from "@conotes/protocol";
import type { EditorState } from "prosemirror-state";

const reach = anchorContextLength * 4;

export function selectionAnchor(state: EditorState): CommentAnchor | null {
  const { from, to, empty } = state.selection;
  if (empty) return null;
  const { doc } = state;
  const quote = doc.textBetween(from, to, "\n", " ");
  if (quote.trim() === "") return null;
  const before = doc
    .textBetween(Math.max(0, from - reach), from, "\n", " ")
    .slice(-anchorContextLength);
  const after = doc
    .textBetween(to, Math.min(doc.content.size, to + reach), "\n", " ")
    .slice(0, anchorContextLength);
  return { quote, before, after };
}
