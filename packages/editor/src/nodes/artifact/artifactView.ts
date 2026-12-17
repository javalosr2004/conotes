import type { Node } from "prosemirror-model";
import type { EditorView, NodeView } from "prosemirror-view";
import { fileName, stringAttr } from "../../schema/attrs";
import type { FileLinks } from "../nodeViews";

export function artifactSandbox(href: string): string {
  return /\.html?(?:[?#]|$)/i.test(href) ? "allow-scripts" : "";
}

function isSvg(href: string): boolean {
  return /\.svg(?:[?#]|$)/i.test(href);
}

function button(doc: Document, label: string, run: () => void): HTMLElement {
  const element = doc.createElement("button");
  element.type = "button";
  element.textContent = label;
  element.addEventListener("click", run);
  return element;
}

function inlineBody(
  doc: Document,
  href: string,
  title: string,
  links: FileLinks,
): HTMLElement {
  if (isSvg(href)) {
    const image = doc.createElement("img");
    image.className = "artifact-image";
    image.alt = title;
    image.src = links.fileUrl(href);
    return image;
  }
  const frame = doc.createElement("iframe");
  frame.className = "artifact-frame";
  frame.title = title;
  frame.loading = "lazy";
  frame.setAttribute("sandbox", artifactSandbox(href));
  frame.setAttribute("referrerpolicy", "no-referrer");
  frame.src = links.fileUrl(href);
  return frame;
}

export function artifactNodeView(
  node: Node,
  view: EditorView,
  getPos: () => number | undefined,
  links: FileLinks,
): NodeView {
  const doc = view.dom.ownerDocument;
  const href = stringAttr(node.attrs, "href");
  const name = fileName(href);
  const title = stringAttr(node.attrs, "title") || name;
  const inline = node.attrs.inline === true;
  const figure = doc.createElement("figure");
  figure.className = inline ? "artifact" : "artifact is-card";
  const header = doc.createElement("figcaption");
  const label = doc.createElement("span");
  label.className = "artifact-title";
  label.textContent = title;
  header.append(label);
  if (!inline && title !== name) {
    const file = doc.createElement("span");
    file.className = "artifact-file";
    file.textContent = name;
    header.append(file);
  }
  const actions: HTMLElement[] = [];
  if (view.editable) {
    actions.push(
      button(doc, inline ? "Show as link" : "Show inline", () => {
        const pos = getPos();
        if (pos === undefined) return;
        view.dispatch(view.state.tr.setNodeAttribute(pos, "inline", !inline));
      }),
    );
  }
  actions.push(
    button(doc, "Open", () => {
      links.openLink(href);
    }),
  );
  header.append(...actions);
  figure.append(header);
  if (inline) figure.append(inlineBody(doc, href, title, links));
  return {
    dom: figure,
    stopEvent: (event) =>
      event.target instanceof Element &&
      event.target.closest("button") !== null,
    ignoreMutation: () => true,
  };
}
