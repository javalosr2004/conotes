import { parseMarkdown } from "@conotes/core";
import { chartSpecSchema } from "@conotes/protocol";
import { createChart } from "../nodes/chart/chartView";
import { partialChartSpec } from "../nodes/chart/partialChart";
import { createNativeSvg } from "../nodes/svg/nativeSvg";
import { repairPartialSvg } from "../nodes/svg/partialSvg";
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

type LiveKind = "svg" | "chart";

interface LiveBlock {
  kind: LiveKind;
  update(body: string): void;
}

interface RenderedBlock {
  source: string;
  nodes: ChildNode[];
  destroy: (() => void)[];
  live: LiveBlock | null;
}

const drawingFence =
  /^ {0,3}(`{3,}|~{3,})(svg|chart)[ \t]*\n([\s\S]*?)(?:\n {0,3}\1[`~]*[ \t]*)?$/;

function fenceOf(source: string): { kind: LiveKind; body: string } | null {
  const match = drawingFence.exec(source.trimEnd());
  const kind = match?.[2];
  if (kind !== "svg" && kind !== "chart") return null;
  return { kind, body: match?.[3] ?? "" };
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
    const chart = createChart(doc, parsed.data);
    holder.replaceWith(chart.dom);
    destroy.push(() => {
      chart.destroy();
    });
  }
  for (const holder of root.querySelectorAll("pre[data-svg]")) {
    const box = doc.createElement("div");
    box.className = "svg-preview";
    const drawing = createNativeSvg(doc);
    box.append(drawing.element);
    drawing.show(holder.textContent, false);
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
  const fence = fenceOf(source);
  if (fence !== null) {
    const block = fence.kind === "svg" ? liveSvg(doc) : liveChart(doc);
    block.source = source;
    block.live?.update(fence.body);
    return block;
  }
  const parsed = parseMarkdown(source).doc;
  const inert = doc.implementation.createHTMLDocument("");
  const built = clipboardSerializer.serializeFragment(parsed.content, {
    document: inert,
  });
  keepImagesLocal(built, (href) => options.workspaceFileUrl(href));
  const fragment = doc.adoptNode(built);
  const destroy = enhance(doc, fragment);
  return { source, nodes: [...fragment.childNodes], destroy, live: null };
}

function liveSvg(doc: Document): RenderedBlock {
  const box = doc.createElement("div");
  box.className = "svg-preview";
  const drawing = createNativeSvg(doc);
  box.append(drawing.element);
  const update = (body: string): void => {
    const repaired = repairPartialSvg(body);
    if (repaired !== null) drawing.show(repaired, true);
  };
  return {
    source: "",
    nodes: [box],
    destroy: [],
    live: { kind: "svg", update },
  };
}

function liveChart(doc: Document): RenderedBlock {
  const box = doc.createElement("div");
  const source = doc.createElement("pre");
  const code = doc.createElement("code");
  source.append(code);
  box.append(source);
  let chart: ReturnType<typeof createChart> | null = null;
  const update = (body: string): void => {
    const spec = partialChartSpec(body);
    if (spec === null) {
      if (chart === null) code.textContent = body;
      return;
    }
    if (chart === null) {
      chart = createChart(doc, spec);
      box.replaceChildren(chart.dom);
    } else {
      chart.update(spec);
    }
  };
  return {
    source: "",
    nodes: [box],
    destroy: [() => chart?.destroy()],
    live: { kind: "chart", update },
  };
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
    const fence = fenceOf(source);
    if (fence !== null && old?.live?.kind === fence.kind) {
      old.live.update(fence.body);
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
