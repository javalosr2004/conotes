import type { Mark, Node } from "prosemirror-model";
import { Transform } from "prosemirror-transform";
import { escapeText } from "./inline";

export interface MentionTarget {
  kind: "person" | "agent";
  id: string;
}

export interface Mention {
  target: MentionTarget;
  id: string | null;
  label: string;
  context: string;
}

const hrefPattern =
  /^mention:(person|agent)\/([^/?#\s()<>]+)(?:#([A-Za-z0-9_-]{1,40}))?$/;
const markdownPattern = /\[((?:\\.|[^\\\]])*)\]\((mention:[^)\s]+)\)/g;

export function mentionHref(
  target: MentionTarget,
  mentionId: string | null = null,
): string {
  const id = encodeURIComponent(target.id).replace(
    /[!'()*~]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `mention:${target.kind}/${id}${mentionId === null ? "" : `#${mentionId}`}`;
}

export function newMentionId(): string {
  return crypto.randomUUID().replaceAll("-", "").slice(0, 12);
}

export function mentionIdOf(href: string): string | null {
  return hrefPattern.exec(href)?.[3] ?? null;
}

export function mentionTarget(href: string): MentionTarget | null {
  const match = hrefPattern.exec(href);
  const kind = match?.[1];
  const encoded = match?.[2];
  if (kind === undefined || encoded === undefined) return null;
  try {
    const id = decodeURIComponent(encoded);
    if (id === "") return null;
    return { kind: kind === "agent" ? "agent" : "person", id };
  } catch {
    return null;
  }
}

export function mentionKey(target: MentionTarget): string {
  return `${target.kind}/${target.id}`;
}

export function mentionMarkdown(label: string, target: MentionTarget): string {
  return `[${escapeText(`@${label.replace(/^@/, "")}`)}](${mentionHref(target)})`;
}

export function mentionsInText(markdown: string): Mention[] {
  return splitMentions(markdown).flatMap((part) =>
    "target" in part ? [{ ...part, context: markdown }] : [],
  );
}

export type MentionPart =
  | { text: string }
  | { label: string; target: MentionTarget; id: string | null };

export function splitMentions(markdown: string): MentionPart[] {
  const parts: MentionPart[] = [];
  let at = 0;
  for (const match of markdown.matchAll(markdownPattern)) {
    const href = match[2] ?? "";
    const target = mentionTarget(href);
    if (target === null) continue;
    if (match.index > at) parts.push({ text: markdown.slice(at, match.index) });
    parts.push({
      label: (match[1] ?? "").replace(/\\(.)/g, "$1"),
      target,
      id: mentionIdOf(href),
    });
    at = match.index + match[0].length;
  }
  if (at < markdown.length) parts.push({ text: markdown.slice(at) });
  return parts;
}

export function plainMentions(markdown: string): string {
  return splitMentions(markdown)
    .map((part) => ("text" in part ? part.text : part.label))
    .join("");
}

function mentionMark(node: Node): Mark | null {
  return (
    node.marks.find(
      (mark) =>
        mark.type.name === "link" &&
        typeof mark.attrs.href === "string" &&
        mentionTarget(mark.attrs.href) !== null,
    ) ?? null
  );
}

interface MentionSpan {
  mention: Mention;
  mark: Mark;
  from: number;
  to: number;
}

function mentionSpans(doc: Node): MentionSpan[] {
  const found: MentionSpan[] = [];
  doc.descendants((node, start) => {
    if (!node.isTextblock) return true;
    let open: MentionSpan | null = null;
    node.forEach((child, offset) => {
      const mark = child.isText ? mentionMark(child) : null;
      const from = start + 1 + offset;
      if (mark === null) {
        open = null;
        return;
      }
      if (open?.mark.eq(mark) === true) {
        open.mention.label += child.text ?? "";
        open.to = from + child.nodeSize;
        return;
      }
      const href = String(mark.attrs.href);
      const target = mentionTarget(href);
      if (target === null) return;
      const span: MentionSpan = {
        mention: {
          target,
          id: mentionIdOf(href),
          label: child.text ?? "",
          context: node.textContent,
        },
        mark,
        from,
        to: from + child.nodeSize,
      };
      found.push(span);
      open = span;
    });
    return false;
  });
  return found;
}

export function mentionsInDoc(doc: Node): Mention[] {
  return mentionSpans(doc).map((span) => span.mention);
}

export function mentionRange(
  doc: Node,
  id: string,
): { from: number; to: number } | null {
  const span = mentionSpans(doc).find((item) => item.mention.id === id);
  return span === undefined ? null : { from: span.from, to: span.to };
}

function sameMention(mention: Mention): string {
  return JSON.stringify([
    mentionKey(mention.target),
    mention.label,
    mention.context,
  ]);
}

export function keepMentionIds(
  before: Node,
  after: Node,
  freshId: () => string = newMentionId,
): Node {
  const spans = mentionSpans(after);
  const bare = spans.filter((span) => span.mention.id === null);
  if (bare.length === 0) return after;
  const present = new Set(spans.flatMap((span) => span.mention.id ?? []));
  const earlier = new Map<string, (string | null)[]>();
  for (const { mention } of mentionSpans(before)) {
    if (mention.id !== null && present.has(mention.id)) continue;
    const key = sameMention(mention);
    earlier.set(key, [...(earlier.get(key) ?? []), mention.id]);
  }
  const transform = new Transform(after);
  for (const span of bare) {
    const match = earlier.get(sameMention(span.mention))?.shift();
    if (match === null) continue;
    const href = mentionHref(span.mention.target, match ?? freshId());
    transform.removeMark(span.from, span.to, span.mark);
    transform.addMark(
      span.from,
      span.to,
      span.mark.type.create({ ...span.mark.attrs, href }),
    );
  }
  return transform.doc;
}
