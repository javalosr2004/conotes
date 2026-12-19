import {
  isMarkdownName,
  readPage,
  withoutMarkdownExtension,
  writePage,
} from "@conotes/core";
import { posix } from "node:path";
import type { Mark, Node } from "prosemirror-model";
import { Transform } from "prosemirror-transform";
import type { Step } from "prosemirror-transform";
import type { Tree } from "../workspace/scanTree";

export type PathMove = (path: string) => string | null;

const external = /^(?:[a-z][a-z0-9+.-]*:|#|\/)/i;

function splitHref(href: string): { path: string; suffix: string } {
  const at = href.search(/[?#]/);
  return at === -1
    ? { path: href, suffix: "" }
    : { path: href.slice(0, at), suffix: href.slice(at) };
}

function resolveHref(fromFile: string, href: string): string | null {
  if (href === "" || external.test(href)) return null;
  const { path } = splitHref(href);
  if (path === "") return null;
  let decoded: string;
  try {
    decoded = decodeURI(path);
  } catch {
    return null;
  }
  const resolved = posix.normalize(
    posix.join(posix.dirname(fromFile), decoded),
  );
  return resolved.startsWith("../") || resolved === ".." ? null : resolved;
}

function encodeHref(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

function movedHref(
  href: string,
  oldFile: string,
  newFile: string,
  moved: PathMove,
): string | null {
  const target = resolveHref(oldFile, href);
  if (target === null) return null;
  const newTarget = moved(target) ?? target;
  if (resolveHref(newFile, href) === newTarget) return null;
  const relative = posix.relative(posix.dirname(newFile), newTarget);
  return encodeHref(relative) + splitHref(href).suffix;
}

export function hrefTargets(doc: Node, file: string): string[] {
  const targets: string[] = [];
  const add = (href: unknown): void => {
    if (typeof href !== "string") return;
    const target = resolveHref(file, href);
    if (target !== null) targets.push(target);
  };
  doc.descendants((node) => {
    add(node.attrs.href);
    add(node.attrs.src);
    for (const mark of node.marks) add(mark.attrs.href);
  });
  return targets;
}

export interface LinkSpot {
  target: string;
  snippet: string;
}

const snippetWidth = 120;

function snippetAround(text: string, at: number): string {
  const start = Math.max(0, Math.min(at - 40, text.length - snippetWidth));
  const end = Math.min(text.length, start + snippetWidth);
  const line = text.slice(start, end).replace(/\s+/g, " ").trim();
  return (start > 0 ? "…" : "") + line + (end < text.length ? "…" : "");
}

export function pageLinkSpots(doc: Node, file: string): LinkSpot[] {
  const spots: LinkSpot[] = [];
  const add = (href: unknown, snippet: () => string): void => {
    if (typeof href !== "string") return;
    const target = resolveHref(file, href);
    if (target !== null && isMarkdownName(target)) {
      spots.push({ target, snippet: snippet() });
    }
  };
  doc.descendants((node) => {
    if (!node.isTextblock) {
      add(node.attrs.href, () => "");
      return true;
    }
    let at = 0;
    node.forEach((child) => {
      const snippet = (): string => snippetAround(node.textContent, at);
      add(child.attrs.href, snippet);
      for (const mark of child.marks) add(mark.attrs.href, snippet);
      at += child.textContent.length;
    });
    return false;
  });
  return spots;
}

export function relinkSteps(
  doc: Node,
  oldFile: string,
  newFile: string,
  moved: PathMove,
  retitle: (oldTarget: string, title: string) => string,
): Step[] {
  const transform = new Transform(doc);
  doc.descendants((node, position) => {
    for (const key of ["href", "src"]) {
      const value: unknown = node.attrs[key];
      if (typeof value !== "string") continue;
      const href = movedHref(value, oldFile, newFile, moved);
      const attrs: Record<string, unknown> = { ...node.attrs };
      if (href !== null) attrs[key] = href;
      const target = resolveHref(oldFile, value);
      if (
        node.type.name === "page_chip" &&
        target !== null &&
        moved(target) !== null
      ) {
        attrs.title = retitle(target, String(node.attrs.title));
      }
      if (href === null && attrs.title === node.attrs.title) continue;
      transform.setNodeMarkup(position, undefined, attrs);
    }
    const link = node.marks.find((mark: Mark) => mark.type.name === "link");
    const value: unknown = link?.attrs.href;
    if (link !== undefined && typeof value === "string") {
      const href = movedHref(value, oldFile, newFile, moved);
      if (href !== null) {
        const end = position + node.nodeSize;
        transform.removeMark(position, end, link);
        transform.addMark(
          position,
          end,
          link.type.create({ ...link.attrs, href }),
        );
      }
    }
  });
  return transform.steps;
}

export function relinkedCopy(
  text: string,
  oldFile: string,
  newFile: string,
  copied: PathMove,
): string {
  const page = readPage(text);
  const { doc } = page.markdown;
  const steps = relinkSteps(
    doc,
    oldFile,
    newFile,
    copied,
    (_target, title) => title,
  );
  if (steps.length === 0) return text;
  const transform = new Transform(doc);
  for (const step of steps) transform.step(step);
  return writePage(page, transform.doc);
}

export function folderPagesLinkedFrom(
  doc: Node,
  file: string,
  tree: Tree,
): string[] {
  const ids: string[] = [];
  for (const target of hrefTargets(doc, file)) {
    const item = tree.byPath.get(withoutMarkdownExtension(target));
    if (
      isMarkdownName(target) &&
      item?.entry.kind === "page" &&
      !isMarkdownName(item.entry.path) &&
      item.entry.id !== null
    ) {
      ids.push(item.entry.id);
    }
  }
  return ids;
}
