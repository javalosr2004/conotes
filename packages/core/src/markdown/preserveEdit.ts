import type { Node } from "prosemirror-model";
import { escapeText } from "./inline";
import { parseMarkdown } from "./parse.hot";
import { serializeBlock } from "./serialize.hot";
import type { SourceBlock } from "./parse.hot";

function positions(
  text: string,
  before: string,
  start: number,
  end: number,
): Set<number> {
  const offsets = new Set<number>();
  const removed = before.slice(start, end);
  if (start === 0) offsets.add(0);
  if (end === before.length) offsets.add(text.length - removed.length);
  offsets.add(start);
  offsets.add(text.length - (before.length - start));
  for (const size of [32, 8, 2, 1]) {
    for (const [from, to] of [
      [Math.max(0, start - size), end],
      [start, end + size],
    ] as const) {
      const needle = before.slice(from, to);
      if (needle === "") continue;
      const first = text.indexOf(needle);
      if (first < 0) continue;
      offsets.add(first + start - from);
      offsets.add(text.lastIndexOf(needle) + start - from);
    }
  }
  return offsets;
}

interface Edit {
  start: number;
  end: number;
  inserted: string;
}

function edits(before: string, after: string, offset = 0, depth = 0): Edit[] {
  let start = 0;
  while (start < before.length && before[start] === after[start]) start += 1;
  let end = before.length;
  let nextEnd = after.length;
  while (
    end > start &&
    nextEnd > start &&
    before[end - 1] === after[nextEnd - 1]
  ) {
    end -= 1;
    nextEnd -= 1;
  }
  if (start === end && start === nextEnd) return [];
  if (depth < 3) {
    const width = 8;
    const stride = Math.max(width, Math.ceil((end - start) / 64));
    for (let at = start; at + width <= end; at += stride) {
      const anchor = before.slice(at, at + width);
      const found = after.indexOf(anchor, start);
      if (found < start || found + width > nextEnd) continue;
      return [
        ...edits(
          before.slice(start, at),
          after.slice(start, found),
          offset + start,
          depth + 1,
        ),
        ...edits(
          before.slice(at + width, end),
          after.slice(found + width, nextEnd),
          offset + at + width,
          depth + 1,
        ),
      ];
    }
  }
  return [
    {
      start: offset + start,
      end: offset + end,
      inserted: after.slice(start, nextEnd),
    },
  ];
}

export function preserveEdit(original: SourceBlock, node: Node): string | null {
  if (!original.node.sameMarkup(node) || node.type.spec.code === true)
    return null;
  const markup = original.node.textContent === node.textContent;
  const before = markup
    ? serializeBlock(original.node, null, false)
    : original.node.textContent;
  const after = markup ? serializeBlock(node, null, false) : node.textContent;
  if (before === after || before === "") return null;
  const changes = edits(before, after);
  if (changes.some((edit) => edit.inserted.includes("\n"))) return null;
  const limit = Math.min(
    32,
    Math.max(1, Math.floor(256_000 / Math.max(1, original.text.length))),
  );
  let variants = [{ text: original.text, boundary: original.text.length }];
  for (const edit of changes.toReversed()) {
    const removed = before.slice(edit.start, edit.end);
    const offsets = positions(original.text, before, edit.start, edit.end);
    const next: typeof variants = [];
    for (const at of offsets) {
      if (
        at < 0 ||
        at > original.text.length ||
        !original.text.startsWith(removed, at)
      )
        continue;
      for (const replacement of new Set([
        edit.inserted,
        escapeText(edit.inserted),
      ])) {
        for (const variant of variants) {
          if (at + removed.length > variant.boundary) continue;
          next.push({
            text:
              variant.text.slice(0, at) +
              replacement +
              variant.text.slice(at + removed.length),
            boundary: at,
          });
          if (next.length === limit) break;
        }
        if (next.length === limit) break;
      }
      if (next.length === limit) break;
    }
    variants = next;
    if (variants.length === 0) return null;
  }
  for (const { text } of variants) {
    const parsed = parseMarkdown(text).doc;
    if (parsed.childCount === 1 && parsed.firstChild?.eq(node) === true)
      return text;
  }
  return null;
}
