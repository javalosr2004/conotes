import type { Node } from "prosemirror-model";
import { parseMarkdown } from "./parse.hot";
import type { MarkdownSource, SourceBlock } from "./parse.hot";
import { listMarker, sameListKind, serializeBlock } from "./serialize.hot";
import { normalizeBlock } from "./normalize";

export interface PageSource {
  byteOrderMark: string;
  frontmatter: string;
  markdown: MarkdownSource;
}

const byteOrderMark = "\ufeff";
const frontmatterPattern =
  /^---[ \t]*\r?\n(?:[\s\S]*?\r?\n)?---[ \t]*(?:\r?\n|$)/;

export function readPage(file: string): PageSource {
  const mark = file.startsWith(byteOrderMark) ? byteOrderMark : "";
  const content = file.slice(mark.length);
  const frontmatter = frontmatterPattern.exec(content)?.[0] ?? "";
  return {
    byteOrderMark: mark,
    frontmatter,
    markdown: parseMarkdown(content.slice(frontmatter.length)),
  };
}

function roundTrips(text: string, node: Node): boolean {
  const doc = parseMarkdown(text).doc;
  return doc.childCount === 1 && doc.firstChild?.eq(node) === true;
}

export function canonicalBlock(node: Node, avoidMarker: string | null): string {
  const text = serializeBlock(node, avoidMarker, false);
  if (roundTrips(text, node)) return text;
  return serializeBlock(node, avoidMarker, true);
}

interface Piece {
  node: Node;
  text: string;
  index: number | null;
}

function collidesWithPrevious(
  previous: Piece | undefined,
  node: Node,
  text: string,
): boolean {
  if (previous === undefined || !sameListKind(previous.node, node))
    return false;
  return listMarker(previous.text) === listMarker(text);
}

function equalBlockFrom(
  blocks: readonly SourceBlock[],
  from: number,
  node: Node,
): number | undefined {
  for (let index = from; index < blocks.length; index += 1) {
    if (blocks[index]?.node.eq(node) === true) return index;
  }
  return undefined;
}

function originalIndexes(
  source: MarkdownSource | null,
  doc: Node,
): (number | undefined)[] {
  const blocks = source?.blocks ?? [];
  const byIdentity = new Map<Node, number>();
  blocks.forEach((block, index) => {
    if (!byIdentity.has(block.node)) byIdentity.set(block.node, index);
  });
  const indexes: (number | undefined)[] = [];
  let next = 0;
  doc.forEach((child) => {
    const index = byIdentity.get(child) ?? equalBlockFrom(blocks, next, child);
    if (index !== undefined) next = index + 1;
    indexes.push(index);
  });
  return indexes;
}

export function writeMarkdown(
  source: MarkdownSource | null,
  doc: Node,
): string {
  const originals = originalIndexes(source, doc);
  const pieces: Piece[] = [];
  doc.forEach((child, _offset, position) => {
    const previous = pieces.at(-1);
    const index = originals[position];
    const original = index === undefined ? undefined : source?.blocks[index];
    const adjacent = index !== undefined && previous?.index === index - 1;
    if (index !== undefined && original !== undefined) {
      if (adjacent || !collidesWithPrevious(previous, child, original.text)) {
        pieces.push({ node: child, text: original.text, index });
        return;
      }
    }
    const node = normalizeBlock(child);
    if (node === null) return;
    const avoid =
      previous !== undefined && sameListKind(previous.node, node)
        ? listMarker(previous.text)
        : null;
    pieces.push({ node, text: canonicalBlock(node, avoid), index: null });
  });
  const separators = pieces.map((piece, position) => {
    const previous = pieces[position - 1];
    if (previous === undefined)
      return piece.index === 0 ? (source?.leading ?? "") : "";
    if (previous.index !== null && piece.index === previous.index + 1) {
      return source?.gaps[previous.index] ?? "\n\n";
    }
    keepApart(previous, piece);
    return "\n\n";
  });
  const last = pieces.at(-1);
  if (last === undefined) return "";
  const blockCount = source?.blocks.length ?? 0;
  const keepsTrailing = last.index !== null && last.index === blockCount - 1;
  const body = pieces.map(
    (piece, position) => (separators[position] ?? "") + piece.text,
  );
  return body.join("") + (keepsTrailing ? (source?.trailing ?? "") : "\n");
}

function staysApart(first: Piece, second: Piece): boolean {
  const doc = parseMarkdown(`${first.text}\n\n${second.text}`).doc;
  return (
    doc.childCount === 2 &&
    doc.child(0).eq(first.node) &&
    doc.child(1).eq(second.node)
  );
}

function keepApart(first: Piece, second: Piece): void {
  if (staysApart(first, second)) return;
  if (first.index !== null) first.text = canonicalBlock(first.node, null);
  if (staysApart(first, second)) return;
  const avoid = sameListKind(first.node, second.node)
    ? listMarker(first.text)
    : null;
  second.text = canonicalBlock(second.node, avoid);
}

export function writePage(source: PageSource, doc: Node): string {
  return (
    source.byteOrderMark +
    source.frontmatter +
    writeMarkdown(source.markdown, doc)
  );
}

export function serializeDoc(doc: Node): string {
  return writeMarkdown(null, doc);
}
