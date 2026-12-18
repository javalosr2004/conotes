import { parseMarkdown } from "@conotes/core";
import { chartSpecSchema } from "@conotes/protocol";
import { createChart } from "../nodes/chart/chartView";
import { createSvgFrame } from "../nodes/svg/svgView";
import { clipboardSerializer } from "../schema/domSpecs";
import {
  closeOpenSyntax,
  lastBlock,
  noBlocks,
  splitReply,
} from "./replyBlocks";

export interface MarkdownView {
  readonly element: HTMLElement;
  show(text: string, streaming: boolean): void;
  destroy(): void;
}

export interface MarkdownViewOptions {
  className: string;
  openLink(href: string): void;
  workspaceFileUrl(href: string): string | null;
}

interface RenderedBlock {
  source: string;
  nodes: ChildNode[];
  destroy: (() => void)[];
  draw: ((svg: string) => void) | null;
}

const svgFence =
  /^ {0,3}(`{3,}|~{3,})svg[ \t]*\n([\s\S]*?)(?:\n {0,3}\1[`~]*[ \t]*)?$/;

function drawingIn(source: string): string | null {
  return svgFence.exec(source.trimEnd())?.[2] ?? null;
}

function svgBox(doc: Document): {
  box: HTMLElement;
  draw: (svg: string) => void;
} {
  const box = doc.createElement("div");
  box.className = "svg-preview";
  const { frame, show } = createSvgFrame(doc);
  box.append(frame);
  return { box, draw: show };
}

const external = /^(?:https?:|mailto:)/i;

function keepImagesLocal(
  root: ParentNode,
  workspaceFileUrl: (href: string) => string | null,
): void {
  for (const image of root.querySelectorAll("img")) {
    const src = image.getAttribute("src") ?? "";
    const local = /^data:image\//i.test(src) ? src : workspaceFileUrl(src);
    if (local !== null) {
      image.setAttribute("src", local);
      continue;
    }
    const link = image.ownerDocument.createElement("a");
    link.setAttribute("href", src);
    link.className = "remote-image";
    const alt = image.getAttribute("alt") ?? "";
    link.textContent = alt === "" ? src : alt;
    image.replaceWith(link);
  }
}

function enhance(doc: Document, root: ParentNode): (() => void)[] {
  const destroy: (() => void)[] = [];
  for (const holder of root.querySelectorAll("[data-chart]")) {
    const parsed = chartSpecSchema.safeParse(
      JSON.parse(holder.getAttribute("data-chart") ?? "null"),
    );
    if (!parsed.success) continue;
    const chart = createChart(doc, parsed.data, false);
    holder.replaceWith(chart.dom);
    destroy.push(() => {
      chart.destroy();
    });
  }
  for (const holder of root.querySelectorAll("pre[data-svg]")) {
    const { box, draw } = svgBox(doc);
    draw(holder.textContent);
    holder.replaceWith(box);
  }
  for (const wide of root.querySelectorAll("pre, table")) {
    wide.setAttribute("tabindex", "0");
  }
  for (const link of root.querySelectorAll("a[href]")) {
    if (external.test(link.getAttribute("href") ?? "")) {
      link.setAttribute("target", "_blank");
    }
  }
  return destroy;
}

function render(
  doc: Document,
  source: string,
  options: MarkdownViewOptions,
): RenderedBlock {
  const drawing = drawingIn(source);
  if (drawing !== null) {
    const { box, draw } = svgBox(doc);
    draw(drawing);
    return { source, nodes: [box], destroy: [], draw };
  }
  const parsed = parseMarkdown(source).doc;
  const inert = doc.implementation.createHTMLDocument("");
  const built = clipboardSerializer.serializeFragment(parsed.content, {
    document: inert,
  });
  keepImagesLocal(built, (href) => options.workspaceFileUrl(href));
  const fragment = doc.adoptNode(built);
  const destroy = enhance(doc, fragment);
  return { source, nodes: [...fragment.childNodes], destroy, draw: null };
}

export function createMarkdownView(
  doc: Document,
  options: MarkdownViewOptions,
): MarkdownView {
  const element = doc.createElement("div");
  element.className = options.className;
  let split = noBlocks;
  let blocks: RenderedBlock[] = [];
  let shown = false;

  element.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const href = target.closest("a[href]")?.getAttribute("href");
    if (href == null || external.test(href)) return;
    event.preventDefault();
    options.openLink(href);
  });

  const drop = (block: RenderedBlock): void => {
    for (const node of block.nodes) node.remove();
    for (const stop of block.destroy) stop();
  };

  const place = (index: number, source: string, fade: boolean): void => {
    const old = blocks[index];
    const drawing = old?.draw ? drawingIn(source) : null;
    if (old?.draw && drawing !== null) {
      old.draw(drawing);
      old.source = source;
      return;
    }
    const next = render(doc, source, options);
    if (old === undefined) {
      for (const node of next.nodes) {
        if (fade && node instanceof Element) node.classList.add("block-in");
        element.append(node);
      }
    } else {
      const anchor = old.nodes[0] ?? null;
      for (const node of next.nodes) element.insertBefore(node, anchor);
      drop(old);
    }
    blocks[index] = next;
  };

  return {
    element,
    show(text, streaming) {
      split = splitReply(text, split);
      const last = lastBlock(split);
      const sources = [...split.done];
      if (last.trim() !== "") {
        sources.push(streaming ? closeOpenSyntax(last) : last.trimEnd());
      }
      const fade = shown || streaming;
      shown = true;
      for (const [index, source] of sources.entries()) {
        if (blocks[index]?.source !== source) place(index, source, fade);
      }
      for (const extra of blocks.splice(sources.length)) drop(extra);
    },
    destroy() {
      for (const block of blocks) drop(block);
      blocks = [];
      element.remove();
    },
  };
}
