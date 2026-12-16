import type { Node } from "prosemirror-model";
import type { EditorView, NodeView } from "prosemirror-view";
import { checkedAttr } from "../../schema/attrs";

export function taskItemNodeView(
  node: Node,
  view: EditorView,
  getPos: () => number | undefined,
): NodeView {
  const doc = view.dom.ownerDocument;
  const item = doc.createElement("li");
  const checked = checkedAttr(node.attrs);
  if (checked === null) return { dom: item, contentDOM: item };
  item.className = "task-item";
  item.dataset.checked = String(checked);
  const label = doc.createElement("label");
  label.contentEditable = "false";
  const box = doc.createElement("input");
  box.type = "checkbox";
  box.checked = checked;
  box.setAttribute("aria-label", "Done");
  label.append(box);
  const content = doc.createElement("div");
  item.append(label, content);
  box.addEventListener("change", () => {
    const pos = getPos();
    if (pos === undefined) return;
    view.dispatch(view.state.tr.setNodeAttribute(pos, "checked", box.checked));
  });
  return {
    dom: item,
    contentDOM: content,
    update(next) {
      const nextChecked = checkedAttr(next.attrs);
      if (next.type !== node.type || nextChecked === null) return false;
      box.checked = nextChecked;
      item.dataset.checked = String(nextChecked);
      return true;
    },
    stopEvent: (event) => event.target === box,
    ignoreMutation: (mutation) => !content.contains(mutation.target),
  };
}
