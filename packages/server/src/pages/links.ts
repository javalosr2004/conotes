import {
  isMarkdownName,
  withoutMarkdownExtension,
  resolveWikiLink,
  wikiTarget,
  wikiHref,
  readPage,
  writePage,
} from "@conotes/core";
import { posix } from "node:path";
import type { Mark, Node } from "prosemirror-model";
import { Transform } from "prosemirror-transform";
import type { Step } from "prosemirror-transform";
import { pageFilePath } from "../workspace/scanTree";
import type { Tree } from "../workspace/scanTree";

const treePaths = new WeakMap<Tree, string[]>();

export function linkPaths(tree: Tree): string[] {
  const known = treePaths.get(tree);
  if (known !== undefined) return known;
  const paths = tree.items.map(({ entry }) =>
    entry.kind === "page" ? pageFilePath(entry.path) : entry.path,
  );
  treePaths.set(tree, paths);
  return paths;
}

export type PathMove = (path: string) => string | null;

const external = /^(?:[a-z][a-z0-9+.-]*:|#|\/)/i;

function splitHref(href: string): { path: string; suffix: string } {
  const at = href.search(/[?#]/);
  return at === -1
    ? { path: href, suffix: "" }
    : { path: href.slice(0, at), suffix: href.slice(at) };
}

function resolveHref(
  fromFile: string,
  href: string,
  paths: readonly string[] = [],
): string | null {
  const wiki = wikiTarget(href);
  if (wiki !== null) return resolveWikiLink(fromFile, wiki, paths) ?? null;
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
  paths: readonly string[],
  nextPaths: readonly string[],
): string | null {
  const target = resolveHref(oldFile, href, paths);
  if (target === null) return null;
  const newTarget = moved(target) ?? target;
  const wiki = wikiTarget(href);
  if (wiki !== null) {
    if (resolveWikiLink(newFile, wiki, nextPaths) === newTarget) return null;
    const fragment = wiki.indexOf("#");
    const suffix = fragment < 0 ? "" : wiki.slice(fragment);
    const name = isMarkdownName(wiki.split("#")[0] ?? "")
      ? newTarget
      : withoutMarkdownExtension(newTarget);
    return wikiHref(
      (resolveWikiLink(newFile, name, nextPaths) === newTarget
        ? name
        : "/" + name) + suffix,
    );
  }
  if (resolveHref(newFile, href) === newTarget) return null;
  const relative = posix.relative(posix.dirname(newFile), newTarget);
  return encodeHref(relative) + splitHref(href).suffix;
}

export function hrefTargets(
  doc: Node,
  file: string,
  paths: readonly string[] = [],
): string[] {
  const targets: string[] = [];
  const add = (href: unknown): void => {
    if (typeof href !== "string") return;
    const target = resolveHref(file, href, paths);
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

export function pageLinkReferences(doc: Node): LinkSpot[] {
  const spots: LinkSpot[] = [];
  const add = (href: unknown, snippet: () => string): void => {
    if (typeof href !== "string") return;
    if (wikiTarget(href) !== null || !external.test(href)) {
      spots.push({ target: href, snippet: snippet() });
    }
  };
  doc.descendants((node) => {
    if (!node.isTextblock) {
      add(node.attrs.href, () => "");
      add(node.attrs.src, () => "");
      return true;
    }
    let at = 0;
    node.forEach((child) => {
      const snippet = (): string => snippetAround(node.textContent, at);
      add(child.attrs.href, snippet);
      add(child.attrs.src, snippet);
      for (const mark of child.marks) add(mark.attrs.href, snippet);
      at += child.textContent.length;
    });
    return false;
  });
  return spots;
}

export function resolveLinkSpots(
  references: readonly LinkSpot[],
  file: string,
  paths: readonly string[],
): LinkSpot[] {
  return references.flatMap(({ target: href, snippet }) => {
    const target = resolveHref(file, href, paths);
    return target !== null && isMarkdownName(target)
      ? [{ target, snippet }]
      : [];
  });
}

export function pageLinkSpots(
  doc: Node,
  file: string,
  paths: readonly string[] = [],
): LinkSpot[] {
  return resolveLinkSpots(pageLinkReferences(doc), file, paths);
}

function renamedLabel(
  value: string,
  href: string,
  label: unknown,
): string | null {
  const before = wikiTarget(value);
  const after = wikiTarget(href);
  if (!before || !after || label !== before) return null;
  return posix.basename(before) === posix.basename(after) ? null : after;
}

export function relinkSteps(
  doc: Node,
  oldFile: string,
  newFile: string,
  moved: PathMove,
  retitle: (oldTarget: string, title: string) => string,
  paths: readonly string[] = [],
  nextPaths: readonly string[] = paths.map((path) => moved(path) ?? path),
): Step[] {
  const transform = new Transform(doc);
  doc.descendants((node, originalPosition, parent, index) => {
    const position = transform.mapping.map(originalPosition);
    for (const key of ["href", "src"]) {
      const value: unknown = node.attrs[key];
      if (typeof value !== "string") continue;
      const href = movedHref(value, oldFile, newFile, moved, paths, nextPaths);
      const attrs: Record<string, unknown> = { ...node.attrs };
      if (href !== null) {
        attrs[key] = href;
        if (key === "src")
          attrs.alt = renamedLabel(value, href, attrs.alt) ?? attrs.alt;
      }
      const target = resolveHref(oldFile, value, paths);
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
      const href = movedHref(value, oldFile, newFile, moved, paths, nextPaths);
      if (href !== null) {
        const end = position + node.nodeSize;
        const next = link.type.create({ ...link.attrs, href });
        const label = renamedLabel(value, href, node.text);
        if (
          label !== null &&
          node.marks.length === 1 &&
          !link.isInSet(parent?.maybeChild(index - 1)?.marks ?? []) &&
          !link.isInSet(parent?.maybeChild(index + 1)?.marks ?? [])
        ) {
          transform.replaceWith(
            position,
            end,
            doc.type.schema.text(label, [next]),
          );
        } else {
          transform.removeMark(position, end, link);
          transform.addMark(position, end, next);
        }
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
  for (const target of hrefTargets(doc, file, linkPaths(tree))) {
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
