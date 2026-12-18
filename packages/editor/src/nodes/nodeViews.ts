import { DOMSerializer } from "prosemirror-model";
import type { DOMOutputSpec } from "prosemirror-model";
import type {
  MarkViewConstructor,
  NodeViewConstructor,
} from "prosemirror-view";
import { markDOM, nodeDOM } from "../schema/domSpecs";
import { artifactNodeView } from "./artifact/artifactView";
import { chartNodeView } from "./chart/chartView";
import { codeBlockNodeView } from "./codeBlock/codeBlockView";
import { imageNodeView } from "./image/imageView";
import type { RemoteImages } from "./image/remoteImage";
import { pageChipNodeView } from "./pageChip/pageChipView";
import { svgNodeView } from "./svg/svgView";
import { tableNodeView } from "./table/tableView";
import { taskItemNodeView } from "./taskItem/taskItemView";
import { toggleNodeView, toggleSummaryNodeView } from "./toggle/toggleView";

export interface FileLinks {
  watchFileUrl(href: string, show: (url: string) => void): () => void;
  openLink(href: string): void;
  watchPageIcon(href: string, show: (icon: string | null) => void): () => void;
  remoteImages: RemoteImages;
}

export function renderSpec(
  doc: Document,
  spec: DOMOutputSpec,
): { dom: HTMLElement; contentDOM?: HTMLElement } {
  const { dom, contentDOM } = DOMSerializer.renderSpec(doc, spec);
  if (!(dom instanceof HTMLElement))
    throw new Error("Blocks render as elements");
  if (contentDOM !== undefined && !(contentDOM instanceof HTMLElement)) {
    throw new Error("Block content renders into an element");
  }
  return contentDOM === undefined ? { dom } : { dom, contentDOM };
}

export function createNodeViews(
  links: FileLinks,
): Record<string, NodeViewConstructor> {
  const views: Record<string, NodeViewConstructor> = {};
  for (const [name, toDOM] of Object.entries(nodeDOM)) {
    views[name] = (node, view) =>
      renderSpec(view.dom.ownerDocument, toDOM(node));
  }
  return {
    ...views,
    chart: (node, view) => chartNodeView(node, view.dom.ownerDocument),
    svg: svgNodeView,
    table: tableNodeView,
    artifact: (node, view, getPos) =>
      artifactNodeView(node, view, getPos, links),
    page_chip: (node, view) => pageChipNodeView(node, view, links),
    image: (node, view) => imageNodeView(node, view, links),
    code_block: codeBlockNodeView,
    list_item: taskItemNodeView,
    toggle: toggleNodeView,
    toggle_summary: toggleSummaryNodeView,
  };
}

export function createMarkViews(): Record<string, MarkViewConstructor> {
  const views: Record<string, MarkViewConstructor> = {};
  for (const [name, toDOM] of Object.entries(markDOM)) {
    views[name] = (mark, view) =>
      renderSpec(view.dom.ownerDocument, toDOM(mark));
  }
  return views;
}
