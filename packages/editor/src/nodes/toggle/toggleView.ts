import type { Node } from "prosemirror-model";
import type { Decoration, EditorView, NodeView } from "prosemirror-view";
import { flipToggle, isOpenDecoration } from "./toggle";

export function toggleNodeView(
  node: Node,
  view: EditorView,
  getPos: () => number | undefined,
  decorations: readonly Decoration[],
): NodeView {
  const doc = view.dom.ownerDocument;
  const toggle = doc.createElement("div");
  toggle.className = "toggle";
  const arrow = doc.createElement("button");
  arrow.type = "button";
  arrow.className = "toggle-arrow";
  arrow.contentEditable = "false";
  arrow.setAttribute("aria-label", "Show or hide");
  const content = doc.createElement("div");
  content.className = "toggle-content";
  toggle.append(arrow, content);
  const showOpen = (next: readonly Decoration[]): void => {
    arrow.setAttribute("aria-expanded", String(next.some(isOpenDecoration)));
  };
  showOpen(decorations);
  arrow.addEventListener("mousedown", (event) => {
    event.preventDefault();
    const pos = getPos();
    if (pos !== undefined) view.dispatch(flipToggle(view.state.tr, pos));
  });
  return {
    dom: toggle,
    contentDOM: content,
    update(next, nextDecorations) {
      if (next.type !== node.type) return false;
      showOpen(nextDecorations);
      return true;
    },
    stopEvent: (event) => event.target === arrow,
    ignoreMutation: (mutation) => !content.contains(mutation.target),
  };
}

export function toggleSummaryNodeView(_node: Node, view: EditorView): NodeView {
  const summary = view.dom.ownerDocument.createElement("div");
  summary.className = "toggle-summary";
  return { dom: summary, contentDOM: summary };
}
