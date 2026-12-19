import { wikiTarget } from "@conotes/core";
import { noteEmbed, noteTarget } from "./noteEmbed";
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
  const target = noteTarget(src);
  if (target !== null) {
    const embed = noteEmbed(doc, src, target, alt);
    const stop = links.watchFileUrl(src, embed.show);
    embed.element.addEventListener("click", (event) => {
      if (!(event.target instanceof Element) || !event.target.closest("a"))
        return;
      event.preventDefault();
      links.openLink(src);
    });
    return {
      dom: embed.element,
      stopEvent: () => true,
      ignoreMutation: () => true,
      destroy: () => {
        stop();
        embed.destroy();
      },
    };
  }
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
  const wiki = wikiTarget(src);
  if (wiki !== null && /^\d+(x\d+)?$/.test(alt)) {
    const [width, height] = alt.split("x");
    image.alt = wiki;
    image.width = Number(width);
    if (height) image.height = Number(height);
  }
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
    if (url === "") {
      image.removeAttribute("src");
      frame.dataset.state = "failed";
      return;
    }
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
