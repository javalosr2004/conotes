import type { Mark, Node } from "prosemirror-model";
import { escapeText } from "./inline";

export interface MentionTarget {
  kind: "person" | "agent";
  id: string;
}

export interface Mention {
  target: MentionTarget;
  label: string;
  context: string;
}

const hrefPattern = /^mention:(person|agent)\/([^/?#\s()<>]+)$/;
const markdownPattern = /\[((?:\\.|[^\\\]])*)\]\((mention:[^)\s]+)\)/g;

export function mentionHref(target: MentionTarget): string {
  const id = encodeURIComponent(target.id).replace(
    /[!'()*~]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `mention:${target.kind}/${id}`;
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
  { text: string } | { label: string; target: MentionTarget };

export function splitMentions(markdown: string): MentionPart[] {
  const parts: MentionPart[] = [];
  let at = 0;
  for (const match of markdown.matchAll(markdownPattern)) {
    const target = mentionTarget(match[2] ?? "");
    if (target === null) continue;
    if (match.index > at) parts.push({ text: markdown.slice(at, match.index) });
    parts.push({ label: (match[1] ?? "").replace(/\\(.)/g, "$1"), target });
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

export function mentionsInDoc(doc: Node): Mention[] {
  const found: Mention[] = [];
  doc.descendants((node) => {
    if (!node.isTextblock) return true;
    let open: { mark: Mark; mention: Mention } | null = null;
    node.forEach((child) => {
      const mark = child.isText ? mentionMark(child) : null;
      if (mark === null) {
        open = null;
        return;
      }
      if (open?.mark.eq(mark) === true) {
        open.mention.label += child.text ?? "";
        return;
      }
      const target = mentionTarget(String(mark.attrs.href));
      if (target === null) return;
      const mention = {
        target,
        label: child.text ?? "",
        context: node.textContent,
      };
      found.push(mention);
      open = { mark, mention };
    });
    return false;
  });
  return found;
}

export function newMentions(
  before: readonly Mention[],
  after: readonly Mention[],
): Mention[] {
  const counts = new Map<string, number>();
  for (const mention of before) {
    const key = mentionKey(mention.target);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const added = new Map<string, Mention>();
  for (const mention of after) {
    const key = mentionKey(mention.target);
    const left = counts.get(key) ?? 0;
    if (left > 0) counts.set(key, left - 1);
    else if (!added.has(key)) added.set(key, mention);
  }
  return [...added.values()];
}
