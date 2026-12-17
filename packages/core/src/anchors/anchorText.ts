import { anchorContextLength } from "@conotes/protocol";
import type { CommentAnchor } from "@conotes/protocol";
import type { Node } from "prosemirror-model";

export interface Range {
  from: number;
  to: number;
}

export const objectMark = "\uFFFC";

export interface DocText {
  text: string;
  positions: number[];
}

export function docText(doc: Node): DocText {
  let text = "";
  const positions: number[] = [];
  const separate = (pos: number): void => {
    if (text === "") return;
    text += "\n";
    positions.push(pos);
  };
  doc.descendants((node, pos) => {
    if (node.isBlock && node.isLeaf) {
      separate(pos);
      text += objectMark;
      positions.push(pos);
      return false;
    }
    if (!node.isTextblock) return true;
    separate(pos);
    node.forEach((child, offset) => {
      const start = pos + 1 + offset;
      if (child.isText) {
        const value = child.text ?? "";
        text += value;
        for (let index = 0; index < value.length; index += 1) {
          positions.push(start + index);
        }
      } else {
        text += objectMark;
        positions.push(start);
      }
    });
    return false;
  });
  positions.push(doc.content.size);
  return { text, positions };
}

function rangeAt(flat: DocText, start: number, length: number): Range {
  const from = flat.positions[start] ?? 0;
  const last = flat.positions[start + length - 1];
  return { from, to: last === undefined ? from : last + 1 };
}

function occurrences(haystack: string, needle: string): number[] {
  const found: number[] = [];
  if (needle === "") return found;
  for (
    let index = haystack.indexOf(needle);
    index !== -1 && found.length < 3;
    index = haystack.indexOf(needle, index + 1)
  ) {
    found.push(index);
  }
  return found;
}

function plain(line: string): string {
  return line
    .replace(/^\s*(?:#{1,6}\s+|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+|>\s*)/, "")
    .replace(/[*_`~]/g, "")
    .trim();
}

function plainLines(markdown: string): string[] {
  return markdown
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map(plain);
}

export function findText(doc: Node, needle: string): Range | null {
  const flat = docText(doc);
  const lines = plainLines(needle);
  for (const candidate of [needle, lines.join("\n"), lines[0] ?? ""]) {
    const found = occurrences(flat.text, candidate);
    if (found.length === 1 && found[0] !== undefined) {
      return rangeAt(flat, found[0], candidate.length);
    }
  }
  return null;
}

export function findAnchor(doc: Node, anchor: CommentAnchor): Range | null {
  const flat = docText(doc);
  const whole = occurrences(
    flat.text,
    anchor.before + anchor.quote + anchor.after,
  );
  if (whole[0] !== undefined) {
    return rangeAt(flat, whole[0] + anchor.before.length, anchor.quote.length);
  }
  const quoted = occurrences(flat.text, anchor.quote);
  if (quoted.length === 1 && quoted[0] !== undefined) {
    return rangeAt(flat, quoted[0], anchor.quote.length);
  }
  return null;
}

export function anchorAt(doc: Node, range: Range): CommentAnchor {
  const flat = docText(doc);
  const start = flat.positions.findIndex((pos) => pos >= range.from);
  const end = flat.positions.findIndex((pos) => pos >= range.to);
  let from = start === -1 ? flat.text.length : start;
  let to = Math.max(from + 1, end === -1 ? flat.text.length : end);
  while (to - from > 1 && flat.text[from] === "\n") from += 1;
  while (to - from > 1 && flat.text[to - 1] === "\n") to -= 1;
  return {
    quote: flat.text.slice(from, to),
    before: flat.text.slice(Math.max(0, from - anchorContextLength), from),
    after: flat.text.slice(to, to + anchorContextLength),
  };
}

export function anchorOf(doc: Node, range: Range): CommentAnchor | null {
  const { positions } = docText(doc);
  const covered = positions
    .slice(0, -1)
    .some((pos) => pos >= range.from && pos < range.to);
  if (!covered) return null;
  const anchor = anchorAt(doc, range);
  return anchor.quote.trim() === "" ? null : anchor;
}
