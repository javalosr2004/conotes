import type { Node } from "prosemirror-model";
import type { EditorView, NodeView } from "prosemirror-view";

export function tableNodeView(node: Node, view: EditorView): NodeView {
  const doc = view.dom.ownerDocument;
  const scroller = doc.createElement("div");
  scroller.className = "table-scroll";
  const table = doc.createElement("table");
  const body = doc.createElement("tbody");
  table.append(body);
  scroller.append(table);
  const showOverflow = (): void => {
    const hidden = scroller.scrollWidth - scroller.clientWidth;
    const left = Math.abs(scroller.scrollLeft);
    scroller.classList.toggle("more-before", hidden > 1 && left > 1);
    scroller.classList.toggle("more-after", hidden > 1 && left < hidden - 1);
  };
  scroller.addEventListener("scroll", showOverflow, { passive: true });
  const Observer = doc.defaultView?.ResizeObserver;
  const resizes = Observer === undefined ? null : new Observer(showOverflow);
  resizes?.observe(scroller);
  resizes?.observe(table);
  return {
    dom: scroller,
    contentDOM: body,
    update: (next) => next.type === node.type,
    ignoreMutation: (mutation) =>
      mutation.type === "attributes" && mutation.target === scroller,
    destroy() {
      resizes?.disconnect();
    },
  };
}
