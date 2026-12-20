import type { Node } from "prosemirror-model";
import type { EditorView, NodeView } from "prosemirror-view";
import { rendererFor } from "../../renderers/renderers";
import { stringAttr } from "../../schema/attrs";

export function codeBlockNodeView(
  node: Node,
  view: EditorView,
  getPos: () => number | undefined,
  find = rendererFor,
): NodeView {
  const doc = view.dom.ownerDocument;
  const block = doc.createElement("div");
  block.className = "code-block";
  const language = doc.createElement("input");
  language.className = "code-language";
  language.placeholder = "Plain text";
  language.spellcheck = false;
  language.setAttribute("aria-label", "Code language");
  language.setAttribute("aria-keyshortcuts", "Meta+Alt+L Control+Alt+L");
  language.title = /Mac|iP(?:hone|ad)/.test(
    view.dom.ownerDocument.defaultView?.navigator.platform ?? "",
  )
    ? "Language (⌥⌘L)"
    : "Language (Ctrl+Alt+L)";
  language.tabIndex = -1;
  language.value = stringAttr(node.attrs, "language");
  const pre = doc.createElement("pre");
  const code = doc.createElement("code");
  pre.append(code);
  block.append(language, pre);
  let current = node;
  const commit = (): void => {
    const pos = getPos();
    const value = language.value.trim();
    if (pos === undefined || value === stringAttr(current.attrs, "language")) {
      return;
    }
    view.dispatch(view.state.tr.setNodeAttribute(pos, "language", value));
  };
  language.addEventListener("change", commit);
  language.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== "Escape") return;
    event.preventDefault();
    commit();
    view.focus();
  });
  return {
    dom: block,
    contentDOM: code,
    update(next) {
      if (
        next.type !== current.type ||
        find(stringAttr(next.attrs, "language")) !== null
      ) {
        return false;
      }
      current = next;
      if (doc.activeElement !== language) {
        language.value = stringAttr(next.attrs, "language");
      }
      return true;
    },
    stopEvent: (event) => event.target === language,
    ignoreMutation: (mutation) => !code.contains(mutation.target),
  };
}
