import type { Node } from "prosemirror-model";
import { Plugin, TextSelection } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import type { EditorView, NodeView } from "prosemirror-view";
import type { Renderer } from "../../renderers/drawing";
import { createPreview } from "../../renderers/preview";
import { rendererFor } from "../../renderers/renderers";
import { stringAttr } from "../../schema/attrs";

export function drawnBlockView(
  renderer: Renderer,
  node: Node,
  view: EditorView,
  getPos: () => number | undefined,
  find = rendererFor,
): NodeView {
  const doc = view.dom.ownerDocument;
  const figure = doc.createElement("figure");
  figure.className = "drawn-block";
  const preview = createPreview(doc, renderer);
  preview.element.contentEditable = "false";
  const source = doc.createElement("pre");
  source.className = "drawn-source";
  const code = doc.createElement("code");
  source.append(code);
  figure.append(preview.element, source);
  let current = node;
  preview.show(node.textContent, { animate: false, streaming: false });
  preview.element.addEventListener("mousedown", (event) => {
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
      if (
        next.type !== current.type ||
        find(stringAttr(next.attrs, "language")) !== renderer
      ) {
        return false;
      }
      if (next.textContent !== current.textContent) {
        preview.show(next.textContent, { animate: true, streaming: false });
      }
      current = next;
      return true;
    },
    ignoreMutation: (mutation) => !code.contains(mutation.target),
    destroy: () => {
      preview.destroy();
    },
  };
}

export const drawnBlockEditing = (find = rendererFor): Plugin =>
  new Plugin({
    props: {
      decorations(state) {
        const { $from } = state.selection;
        for (let depth = $from.depth; depth > 0; depth -= 1) {
          const node = $from.node(depth);
          if (
            node.type.name === "code_block" &&
            find(stringAttr(node.attrs, "language")) !== null
          ) {
            const start = $from.before(depth);
            return DecorationSet.create(state.doc, [
              Decoration.node(start, start + node.nodeSize, {
                class: "is-editing",
              }),
            ]);
          }
        }
        return DecorationSet.empty;
      },
    },
  });
