import { readPage, wikiTarget } from "@conotes/core";
import type { Node } from "prosemirror-model";
import { clipboardSerializer } from "../../schema/domSpecs";
import { numberAttr } from "../../schema/attrs";

export function noteTarget(src: string): string | null {
  const target = wikiTarget(src);
  if (
    target === null ||
    /\.(png|jpe?g|gif|svg|webp|avif|ico|bmp)(?:#|$)/i.test(target)
  )
    return null;
  return target;
}

function section(note: Node, fragment: string): Node[] {
  const nodes: Node[] = [];
  let level: number | null = null;
  for (let i = 0; i < note.childCount; i++) {
    const block = note.child(i);
    if (block.type.name === "heading") {
      const depth = numberAttr(block.attrs, "level", 1);
      if (level !== null && depth <= level) break;
      if (
        level === null &&
        fragment !== "" &&
        block.textContent.trim().toLowerCase() === fragment.toLowerCase()
      ) {
        level = depth;
        continue;
      }
    }
    if (!fragment || level !== null) nodes.push(block);
  }
  return nodes;
}

function preview(
  doc: Document,
  body: string,
  fragment: string,
): DocumentFragment {
  const inert = doc.implementation.createHTMLDocument("");
  const content = inert.createDocumentFragment();
  const blocks = section(readPage(body).markdown.doc, fragment);
  for (const block of blocks)
    content.append(
      clipboardSerializer.serializeNode(block, { document: inert }),
    );
  for (const image of content.querySelectorAll("img"))
    image.replaceWith(image.alt);
  for (const link of content.querySelectorAll("a"))
    link.replaceWith(...link.childNodes);
  if (blocks.length === 0 && fragment) content.append("Heading unavailable");
  return doc.adoptNode(content);
}

export function noteEmbed(
  doc: Document,
  src: string,
  target: string,
  label: string,
): { element: HTMLElement; show: (url: string) => void; destroy: () => void } {
  const element = doc.createElement("span");
  element.className = "note-embed";
  const title = doc.createElement("a");
  title.href = src;
  title.textContent =
    label === target
      ? target.replace(/\.md(?=#|$)/i, "").replace("#", " › ")
      : label;
  const content = doc.createElement("span");
  content.className = "note-embed-body";
  element.append(title, content);
  let request: AbortController | undefined;
  const show = (url: string): void => {
    request?.abort();
    content.replaceChildren();
    if (!url || !url.startsWith("/") || url.startsWith("//")) {
      content.textContent = "Note unavailable";
      return;
    }
    if (!/\.md(?:\?|$)/i.test(url)) return;
    request = new AbortController();
    const { signal } = request;
    content.textContent = "Loading note…";
    void fetch(url, { signal, mode: "same-origin" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Note unavailable");
        const text = await response.text();
        if (!signal.aborted)
          content.replaceChildren(
            preview(doc, text, target.split("#")[1]?.trim() ?? ""),
          );
      })
      .catch(() => {
        if (!signal.aborted) content.textContent = "Note unavailable";
      });
  };
  return { element, show, destroy: () => request?.abort() };
}
