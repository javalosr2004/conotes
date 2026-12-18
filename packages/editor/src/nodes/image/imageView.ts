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
  const fitColumn = (): void => {
    frame.classList.toggle(
      "is-wide",
      image.naturalWidth > view.dom.clientWidth / 2 &&
        (frame.parentElement?.textContent ?? "").trim() !== "",
    );
  };
  image.addEventListener("load", () => {
    frame.dataset.state = "ready";
    fitColumn();
  });
  const window = doc.defaultView;
  window?.addEventListener("resize", fitColumn);
  image.addEventListener("error", () => {
    frame.dataset.state = "failed";
  });
  const stopWatching = links.watchFileUrl(src, (url) => {
    image.src = url;
  });
  frame.append(image);
  return {
    dom: frame,
    ignoreMutation: () => true,
    destroy: () => {
      stopWatching();
      window?.removeEventListener("resize", fitColumn);
    },
  };
}
