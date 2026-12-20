import type { Node } from "prosemirror-model";
import { Plugin, TextSelection } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import type { EditorView, NodeView } from "prosemirror-view";
import type { Renderer } from "../../renderers/drawing";
import { isForControl, openLinksIn } from "../../renderers/controls";
import { createPreview } from "../../renderers/preview";
import { rendererFor } from "../../renderers/renderers";
import { replaceText } from "../../renderers/replaceText";
import { BlockSelection } from "../../plugins/blockSelection";
import type { FileLinks } from "../nodeViews";
import { stringAttr } from "../../schema/attrs";

export function drawnBlockView(
  renderer: Renderer,
  node: Node,
  view: EditorView,
  getPos: () => number | undefined,
  links: Pick<FileLinks, "openLink">,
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
  let drawing = false;
  const show = (source: string, animate: boolean): void => {
    const replace = (text: string): boolean => {
      if (drawing || view.isDestroyed || !view.editable) return false;
      const pos = getPos();
      if (pos === undefined || current.textContent !== source) return false;
      replaceText(view, pos + 1, source, text.replace(/\r\n?/g, "\n"));
      return true;
    };
    drawing = true;
    try {
      preview.show(source, {
        animate,
        streaming: false,
        replace: view.editable ? replace : null,
      });
    } finally {
      drawing = false;
    }
  };
  show(node.textContent, false);
  openLinksIn(preview.element, links);
  preview.element.addEventListener("mousedown", (event) => {
    if (isForControl(event, preview.element)) return;
    const pos = getPos();
    if (pos === undefined) return;
    event.preventDefault();
    const { doc: page, tr } = view.state;
    const block = new BlockSelection(
      page.resolve(pos),
      page.resolve(pos + current.nodeSize),
    );
    view.dispatch(tr.setSelection(block));
    view.focus();
  });
  preview.element.addEventListener("dblclick", (event) => {
    if (isForControl(event, preview.element)) return;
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
      const changed = next.textContent !== current.textContent;
      current = next;
      if (changed) show(next.textContent, true);
      return true;
    },
    stopEvent: (event) => isForControl(event, preview.element),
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
