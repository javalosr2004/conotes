import type { Node } from "prosemirror-model";
import { Plugin, TextSelection } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import type { EditorView, NodeView } from "prosemirror-view";
import { repairPartialSvg } from "./partialSvg";

const frameDocument = [
  "<!doctype html><html><head>",
  `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:">`,
  "<style>:root{color-scheme:dark}html,body{height:100%;margin:0;background:transparent;overflow:hidden}svg{display:block;width:100%;height:100%}</style>",
  "</head><body></body></html>",
].join("");

export function svgAspectRatio(source: string): number | null {
  const viewBox =
    /viewBox\s*=\s*["']\s*-?[\d.]+[\s,]+-?[\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(
      source,
    );
  const width = Number(viewBox?.[1]);
  const height = Number(viewBox?.[2]);
  if (width > 0 && height > 0) return width / height;
  return null;
}

export function createSvgFrame(doc: Document): {
  frame: HTMLIFrameElement;
  show: (source: string) => void;
} {
  const frame = doc.createElement("iframe");
  frame.className = "svg-frame";
  frame.title = "Drawing";
  frame.setAttribute("sandbox", "allow-same-origin");
  frame.setAttribute("referrerpolicy", "no-referrer");
  frame.srcdoc = frameDocument;
  let pending: string | null = null;
  let ready = false;
  const write = (): void => {
    const body = frame.contentDocument?.body;
    if (!ready || pending === null || body === undefined) return;
    body.innerHTML = pending;
    pending = null;
  };
  frame.addEventListener("load", () => {
    ready = true;
    write();
  });
  return {
    frame,
    show(source) {
      const whole = repairPartialSvg(source);
      if (whole === null) return;
      const ratio = svgAspectRatio(whole);
      frame.style.aspectRatio = ratio === null ? "" : String(ratio);
      pending = whole;
      write();
    },
  };
}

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
  const { frame, show } = createSvgFrame(doc);
  preview.append(frame);
  const source = doc.createElement("pre");
  source.className = "svg-source";
  const code = doc.createElement("code");
  source.append(code);
  figure.append(preview, source);
  let current = node;
  show(node.textContent);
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
      if (next.textContent !== current.textContent) show(next.textContent);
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
