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

const unclosedFrontmatter = /^(?:-{0,2}|---[ \t]*\r?(?:\n[\s\S]*)?)$/;

export function pageBody(file: string, complete: boolean): string {
  const content = file.startsWith(byteOrderMark) ? file.slice(1) : file;
  const frontmatter = frontmatterPattern.exec(content)?.[0];
  if (frontmatter !== undefined) return content.slice(frontmatter.length);
  return !complete && unclosedFrontmatter.test(content) ? "" : content;
}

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

type Block = Pick<Piece, "node" | "text">;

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

function staysApart(first: Block, second: Block): boolean {
  const doc = parseMarkdown(`${first.text}\n\n${second.text}`).doc;
  return (
    doc.childCount === 2 &&
    doc.child(0).eq(first.node) &&
    doc.child(1).eq(second.node)
  );
}

function indentedForms(node: Node, text: string): string[] {
  if (node.type.name !== "bullet_list" && node.type.name !== "ordered_list")
    return [text];
  return [0, 1, 2, 3].map((width) =>
    text.replace(/^(?=.)/gm, " ".repeat(width)),
  );
}

function fittingText(
  previous: Block | undefined,
  node: Node,
  next: Block | undefined,
): string {
  const avoid =
    previous !== undefined && sameListKind(previous.node, node)
      ? listMarker(previous.text)
      : null;
  const forms = indentedForms(node, canonicalBlock(node, avoid));
  const afterPrevious = forms.filter(
    (text) => previous === undefined || staysApart(previous, { node, text }),
  );
  return (
    afterPrevious.find(
      (text) => next === undefined || staysApart({ node, text }, next),
    ) ??
    afterPrevious[0] ??
    forms[0] ??
    ""
  );
}

export function writeMarkdown(
  source: MarkdownSource | null,
  doc: Node,
): string {
  const blocks = source?.blocks ?? [];
  const originals = originalIndexes(source, doc);
  const pieces: Piece[] = [];
  doc.forEach((child, _offset, position) => {
    const index = originals[position];
    const original = index === undefined ? undefined : blocks[index];
    if (index !== undefined && original !== undefined) {
      pieces.push({ node: child, text: original.text, index });
      return;
    }
    const node = normalizeBlock(child);
    if (node !== null) pieces.push({ node, text: "", index: null });
  });
  const kept = (piece: Piece | undefined): boolean =>
    piece?.index != null && piece.text === blocks[piece.index]?.text;
  const fromSource = (previous: Piece | undefined, piece: Piece): boolean =>
    kept(previous) &&
    kept(piece) &&
    previous?.index != null &&
    piece.index === previous.index + 1;
  pieces.forEach((piece, position) => {
    const previous = pieces[position - 1];
    if (kept(piece)) {
      if (previous === undefined || fromSource(previous, piece)) return;
      if (staysApart(previous, piece)) return;
    }
    const next = pieces[position + 1];
    piece.text = fittingText(
      previous,
      piece.node,
      kept(next) ? next : undefined,
    );
  });
  const last = pieces.at(-1);
  if (last === undefined) return "";
  const body = pieces.map((piece, position) => {
    const previous = pieces[position - 1];
    if (previous === undefined)
      return (piece.index === 0 ? (source?.leading ?? "") : "") + piece.text;
    const gap = fromSource(previous, piece)
      ? (source?.gaps[previous.index ?? 0] ?? "\n\n")
      : "\n\n";
    return gap + piece.text;
  });
  const keepsTrailing = last.index !== null && last.index === blocks.length - 1;
  return body.join("") + (keepsTrailing ? (source?.trailing ?? "") : "\n");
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
