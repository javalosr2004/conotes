import { noteTarget, noteEmbed } from "../nodes/image/noteEmbed";
import type { Renderers } from "../renderers/renderers";
import { mentionTarget, parseMarkdown } from "@conotes/core";
import type { Renderer } from "../renderers/drawing";
import { createPreview } from "../renderers/preview";
import type { Preview } from "../renderers/preview";
import { languageWord, rendererFor } from "../renderers/renderers";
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
  renderers?: Renderers;
  openLink(href: string): void;
  workspaceFileUrl(href: string): string | null;
}

interface RenderedBlock {
  source: string;
  nodes: ChildNode[];
  destroy: (() => void)[];
  live: { renderer: Renderer; preview: Preview } | null;
}

const drawnFence =
  /^ {0,3}(`{3,}|~{3,})([^\n`]*)\n([\s\S]*?)(?:\n {0,3}\1[`~]*[ \t]*)?$/;

function fenceOf(
  source: string,
  find = rendererFor,
): { renderer: Renderer; body: string } | null {
  const match = drawnFence.exec(source.trimEnd());
  const renderer = find(match?.[2] ?? "");
  if (renderer === null) return null;
  return { renderer, body: match?.[3] ?? "" };
}

const external = /^(?:https?:|mailto:)/i;

function keepImagesLocal(
  root: ParentNode,
  workspaceFileUrl: (href: string) => string | null,
  destroy: (() => void)[],
): void {
  for (const image of root.querySelectorAll("img")) {
    const src = image.getAttribute("src") ?? "";
    const local = /^data:image\//i.test(src) ? src : workspaceFileUrl(src);
    const target = noteTarget(src);
    if (target !== null) {
      const embed = noteEmbed(image.ownerDocument, src, target, image.alt);
      image.replaceWith(embed.element);
      embed.show(local ?? "");
      destroy.push(embed.destroy);
      continue;
    }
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

function enhance(
  doc: Document,
  root: ParentNode,
  find = rendererFor,
): (() => void)[] {
  const destroy: (() => void)[] = [];
  for (const holder of root.querySelectorAll("pre[data-language]")) {
    const renderer = find(holder.getAttribute("data-language") ?? "");
    if (renderer === null) continue;
    const preview = createPreview(doc, renderer);
    preview.show(holder.textContent, { animate: false, streaming: false });
    holder.replaceWith(preview.element);
    destroy.push(() => {
      preview.destroy();
    });
  }
  for (const wide of root.querySelectorAll("pre, table")) {
    wide.setAttribute("tabindex", "0");
  }
  for (const link of root.querySelectorAll("a[href]")) {
    const href = link.getAttribute("href") ?? "";
    if (external.test(href)) link.setAttribute("target", "_blank");
    const target = mentionTarget(href);
    if (target === null) continue;
    const mention = doc.createElement("span");
    mention.className = "mention";
    mention.dataset.kind = target.kind;
    mention.append(...link.childNodes);
    link.replaceWith(mention);
  }
  return destroy;
}

function render(
  doc: Document,
  source: string,
  options: MarkdownViewOptions,
): RenderedBlock {
  const parsed = parseMarkdown(source).doc;
  const inert = doc.implementation.createHTMLDocument("");
  const built = clipboardSerializer.serializeFragment(parsed.content, {
    document: inert,
  });
  const destroy: (() => void)[] = [];
  keepImagesLocal(built, (href) => options.workspaceFileUrl(href), destroy);
  const fragment = doc.adoptNode(built);
  destroy.push(...enhance(doc, fragment, options.renderers?.find));
  return { source, nodes: [...fragment.childNodes], destroy, live: null };
}

function renderDrawn(
  doc: Document,
  source: string,
  renderer: Renderer,
  body: string,
  streaming: boolean,
): RenderedBlock {
  const preview = createPreview(doc, renderer);
  preview.show(body, { animate: false, streaming });
  return {
    source,
    nodes: [preview.element],
    destroy: [
      () => {
        preview.destroy();
      },
    ],
    live: { renderer, preview },
  };
}

const anyFence = /^[\s>*+\-\d.)]*(?:`{3,}|~{3,})\s*([^\s`]+)/gm;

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

  const place = (
    index: number,
    source: string,
    fade: boolean,
    streaming: boolean,
  ): void => {
    const old = blocks[index];
    const fence = fenceOf(source, options.renderers?.find);
    if (fence !== null && old?.live?.renderer === fence.renderer) {
      old.live.preview.show(fence.body, { animate: true, streaming });
      old.source = source;
      return;
    }
    const next =
      fence === null
        ? render(doc, source, options)
        : renderDrawn(doc, source, fence.renderer, fence.body, streaming);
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

  let live = false;
  const stop = options.renderers?.subscribe((languages) => {
    blocks.forEach((block, i) => {
      const fences = block.source.matchAll(anyFence);
      if (
        [...fences].some(([, word = ""]) =>
          languages.includes(languageWord(word)),
        )
      )
        place(i, block.source, false, live);
    });
  });
  return {
    element,
    show(text, streaming) {
      live = streaming;
      split = splitReply(text, split);
      const last = lastBlock(split);
      const sources = [...split.done];
      if (last.trim() !== "") {
        sources.push(streaming ? closeOpenSyntax(last) : last.trimEnd());
      }
      const fade = shown || streaming;
      shown = true;
      for (const [index, source] of sources.entries()) {
        if (blocks[index]?.source !== source) {
          place(index, source, fade, streaming);
        }
      }
      for (const extra of blocks.splice(sources.length)) drop(extra);
    },
    destroy() {
      stop?.();
      for (const block of blocks) drop(block);
      blocks = [];
      element.remove();
    },
  };
}
