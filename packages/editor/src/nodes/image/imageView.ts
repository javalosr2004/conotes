import type { Node } from "prosemirror-model";
import type { EditorView, NodeView } from "prosemirror-view";
import { stringAttr } from "../../schema/attrs";
import type { FileLinks } from "../nodeViews";
import { remoteHost, remoteImageView } from "./remoteImage";

export function imageNodeView(
  node: Node,
  view: EditorView,
  links: FileLinks,
): NodeView {
  const doc = view.dom.ownerDocument;
  const frame = doc.createElement("span");
  frame.className = "image";
  const src = stringAttr(node.attrs, "src");
  const alt = stringAttr(node.attrs, "alt");
  const host = remoteHost(src);
  if (host !== null) {
    const destroy = remoteImageView(frame, src, host, alt, links, view.dom);
    return {
      dom: frame,
      destroy,
      stopEvent: (event) =>
        event.target instanceof Element &&
        event.target.closest("button") !== null,
      ignoreMutation: () => true,
    };
  }
  frame.dataset.state = "loading";
  const image = doc.createElement("img");
  image.alt = alt;
  const title = stringAttr(node.attrs, "title");
  if (title !== "") image.title = title;
  image.addEventListener("load", () => {
    frame.dataset.state = "ready";
  });
  image.addEventListener("error", () => {
    frame.dataset.state = "failed";
  });
  image.src = links.fileUrl(src);
  frame.append(image);
  return { dom: frame, ignoreMutation: () => true };
}
