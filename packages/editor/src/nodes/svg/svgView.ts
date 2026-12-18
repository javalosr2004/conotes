import type { Node } from "prosemirror-model";
import { Plugin, TextSelection } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import type { EditorView, NodeView } from "prosemirror-view";
import { createNativeSvg } from "./nativeSvg";

export function svgNodeView(
  node: Node,
  view: EditorView,
  getPos: () => number | undefined,
): NodeView {
  const doc = view.dom.ownerDocument;
  const figure = doc.createElement("figure");
  figure.className = "svg-block";
  const preview = doc.createElement("div");
  preview.className = "svg-preview";
  preview.contentEditable = "false";
  const drawing = createNativeSvg(doc);
  preview.append(drawing.element);
  const source = doc.createElement("pre");
  source.className = "svg-source";
  const code = doc.createElement("code");
  source.append(code);
  figure.append(preview, source);
  let current = node;
  drawing.show(node.textContent, false);
  preview.addEventListener("mousedown", (event) => {
    const pos = getPos();
    if (pos === undefined) return;
    event.preventDefault();
    const end = pos + current.nodeSize - 1;
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, end)),
    );
    view.focus();
  });
  return {
    dom: figure,
    contentDOM: code,
    update(next) {
      if (next.type !== current.type) return false;
      if (next.textContent !== current.textContent) {
        drawing.show(next.textContent, true);
      }
      current = next;
      return true;
    },
    ignoreMutation: (mutation) => !code.contains(mutation.target),
  };
}

export const svgEditing = new Plugin({
  props: {
    decorations(state) {
      const { $from } = state.selection;
      for (let depth = $from.depth; depth > 0; depth -= 1) {
        if ($from.node(depth).type.name === "svg") {
          const start = $from.before(depth);
          return DecorationSet.create(state.doc, [
            Decoration.node(start, start + $from.node(depth).nodeSize, {
              class: "is-editing",
            }),
          ]);
        }
      }
      return DecorationSet.empty;
    },
  },
});
