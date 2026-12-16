import type { Node } from "prosemirror-model";
import { Plugin } from "prosemirror-state";
import type { EditorState, Transaction } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import type { EditorView, NodeView } from "prosemirror-view";
import { addColumnAtEnd, addRowAtEnd } from "../../commands/tables";

function tableAround(state: EditorState): { pos: number; node: Node } | null {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (node.type.spec.tableRole === "table") {
      return { pos: $from.before(depth), node };
    }
  }
  return null;
}

export const tableCaretPlugin = new Plugin({
  props: {
    decorations(state) {
      const table = tableAround(state);
      if (table === null) return null;
      return DecorationSet.create(state.doc, [
        Decoration.node(table.pos, table.pos + table.node.nodeSize, {
          class: "has-caret",
        }),
      ]);
    },
  },
});

function addButton(
  doc: Document,
  label: string,
  className: string,
  add: () => void,
): HTMLButtonElement {
  const button = doc.createElement("button");
  button.type = "button";
  button.className = `table-add ${className}`;
  button.contentEditable = "false";
  button.tabIndex = -1;
  button.textContent = "+";
  button.title = label;
  button.setAttribute("aria-label", label);
  button.addEventListener("mousedown", (event) => {
    event.preventDefault();
  });
  button.addEventListener("click", add);
  return button;
}

export function tableNodeView(
  node: Node,
  view: EditorView,
  getPos: () => number | undefined,
): NodeView {
  const doc = view.dom.ownerDocument;
  const scroller = doc.createElement("div");
  scroller.className = "table-scroll";
  const frame = doc.createElement("div");
  frame.className = "table-frame";
  const table = doc.createElement("table");
  const body = doc.createElement("tbody");
  const add =
    (grow: (state: EditorState, pos: number) => Transaction | null) =>
    (): void => {
      const pos = getPos();
      const tr = pos === undefined ? null : grow(view.state, pos);
      if (tr !== null) view.dispatch(tr);
      view.focus();
    };
  const addColumn = addButton(
    doc,
    "Add column",
    "add-column",
    add(addColumnAtEnd),
  );
  const addRow = addButton(doc, "Add row", "add-row", add(addRowAtEnd));
  table.append(body);
  frame.append(table, addColumn, addRow);
  scroller.append(frame);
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
    stopEvent: (event) => event.target === addColumn || event.target === addRow,
    ignoreMutation: (mutation) => !body.contains(mutation.target),
    destroy() {
      resizes?.disconnect();
    },
  };
}
