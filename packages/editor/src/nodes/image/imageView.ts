import type { Node } from "prosemirror-model";
import type { EditorView, NodeView } from "prosemirror-view";
import { stringAttr } from "../../schema/attrs";
import type { FileLinks } from "../nodeViews";

export function imageNodeView(
  node: Node,
  view: EditorView,
  links: FileLinks,
): NodeView {
  const doc = view.dom.ownerDocument;
  const frame = doc.createElement("span");
  frame.className = "image";
  frame.dataset.state = "loading";
  const image = doc.createElement("img");
  image.alt = stringAttr(node.attrs, "alt");
  const title = stringAttr(node.attrs, "title");
  if (title !== "") image.title = title;
  image.addEventListener("load", () => {
    frame.dataset.state = "ready";
  });
  image.addEventListener("error", () => {
    frame.dataset.state = "failed";
  });
  image.src = links.fileUrl(stringAttr(node.attrs, "src"));
  frame.append(image);
  return { dom: frame, ignoreMutation: () => true };
}
