import type { Node } from "prosemirror-model";
import type { EditorView, NodeView } from "prosemirror-view";
import { stringAttr } from "../../schema/attrs";
import { pageTitle } from "../../schema/domSpecs";
import type { FileLinks } from "../nodeViews";

export function pageChipNodeView(
  node: Node,
  view: EditorView,
  links: FileLinks,
): NodeView {
  const href = stringAttr(node.attrs, "href");
  const chip = view.dom.ownerDocument.createElement("a");
  chip.className = "page-chip";
  chip.href = href;
  chip.textContent = pageTitle(href, stringAttr(node.attrs, "title"));
  chip.addEventListener("click", (event) => {
    event.preventDefault();
    links.openLink(href);
  });
  const stopWatching = links.watchPageIcon(href, (icon) => {
    if (icon === null) delete chip.dataset.icon;
    else chip.dataset.icon = icon;
  });
  return { dom: chip, ignoreMutation: () => true, destroy: stopWatching };
}
