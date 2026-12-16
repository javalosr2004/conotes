import type { Node } from "prosemirror-model";
import type { EditorView, NodeView } from "prosemirror-view";
import { fileName, stringAttr } from "../../schema/attrs";
import type { FileLinks } from "../nodeViews";

export function artifactSandbox(href: string): string {
  return /\.html?(?:[?#]|$)/i.test(href) ? "allow-scripts" : "";
}

export function artifactNodeView(
  node: Node,
  view: EditorView,
  links: FileLinks,
): NodeView {
  const doc = view.dom.ownerDocument;
  const href = stringAttr(node.attrs, "href");
  const title = stringAttr(node.attrs, "title") || fileName(href);
  const figure = doc.createElement("figure");
  figure.className = "artifact";
  const header = doc.createElement("figcaption");
  const name = doc.createElement("span");
  name.textContent = title;
  const open = doc.createElement("button");
  open.type = "button";
  open.textContent = "Open";
  open.addEventListener("click", () => {
    links.openLink(href);
  });
  header.append(name, open);
  const frame = doc.createElement("iframe");
  frame.className = "artifact-frame";
  frame.title = title;
  frame.loading = "lazy";
  frame.setAttribute("sandbox", artifactSandbox(href));
  frame.setAttribute("referrerpolicy", "no-referrer");
  frame.src = links.fileUrl(href);
  figure.append(header, frame);
  return {
    dom: figure,
    stopEvent: (event) => event.target === open,
    ignoreMutation: () => true,
  };
}
