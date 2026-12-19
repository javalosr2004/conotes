import type { Node } from "prosemirror-model";
import { parseMarkdown } from "./parse.hot";
import type { MarkdownSource, SourceBlock } from "./parse.hot";
import { listMarker, serializeBlock } from "./serialize.hot";
import { normalizeBlock } from "./normalize";
import { preserveEdit } from "./preserveEdit";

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
  fromFile: boolean;
}

type Block = Pick<Piece, "node" | "text">;

const embedLine =
  /^((?:[ \t]*(?:>|(?:[-*+]|\d{1,9}[.)])(?=[ \t])))*[ \t]*)!?(\[[^\n]*\]\([^\n]*\)[ \t]*\r?)$/gm;

function embedMarks(node: Node, marks: boolean[] = []): boolean[] {
  const only = node.type.name === "paragraph" ? node.firstChild : null;
  if (node.type.name === "artifact") marks.push(node.attrs.inline === true);
  else if (node.type.name === "page_chip") marks.push(false);
  else if (node.childCount === 1 && only?.type.name === "image") {
    marks.push(true);
  } else if (
    node.childCount === 1 &&
    only?.marks.some((mark) => mark.type.name === "link") === true
  ) {
    marks.push(false);
  } else if (!node.isTextblock) {
    node.forEach((child) => embedMarks(child, marks));
  }
  return marks;
}

function withEmbedMarks(text: string, node: Node): string | null {
  const marks = embedMarks(node);
  if (marks.length !== [...text.matchAll(embedLine)].length) return null;
  let at = 0;
  const marked = text.replace(
    embedLine,
    (_line, prefix: string, link: string) =>
      `${prefix}${marks[at++] === true ? "!" : ""}${link}`,
  );
  return marked !== text && roundTrips(marked, node) ? marked : null;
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

function gapAfter(text: string): string {
  return /\n[ \t]*$/.test(text) ? "\n" : "\n\n";
}

function staysApart(first: Block, second: Block): boolean {
  const doc = parseMarkdown(
    `${first.text}${gapAfter(first.text)}${second.text}`,
  ).doc;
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
  const neighbours = [previous, next].flatMap((block) =>
    block === undefined ? [] : [listMarker(block.text)],
  );
  const avoids = new Set(neighbours.length === 0 ? [null] : neighbours);
  const forms = [...avoids].flatMap((avoid) =>
    indentedForms(node, canonicalBlock(node, avoid)),
  );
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
      pieces.push({ node: child, text: original.text, index, fromFile: true });
      return;
    }
    const node = normalizeBlock(child);
    if (node === null) return;
    const previous = pieces.at(-1);
    const aligned = previous === undefined ? 0 : (previous.index ?? -2) + 1;
    const block = originals.includes(aligned) ? undefined : blocks[aligned];
    const marked =
      block === undefined
        ? null
        : (preserveEdit(block, node) ?? withEmbedMarks(block.text, node));
    pieces.push(
      marked === null
        ? { node, text: "", index: null, fromFile: false }
        : { node, text: marked, index: aligned, fromFile: true },
    );
  });
  const kept = (piece: Piece | undefined): boolean => piece?.fromFile === true;
  const fromSource = (previous: Piece | undefined, piece: Piece): boolean =>
    kept(previous) &&
    kept(piece) &&
    previous?.index != null &&
    piece.index === previous.index + 1;
  const settled = (piece: Piece | undefined): Block | undefined => {
    if (piece === undefined || kept(piece)) return piece;
    return piece.node.type.name === "raw"
      ? { node: piece.node, text: piece.node.textContent }
      : undefined;
  };
  pieces.forEach((piece, position) => {
    const previous = pieces[position - 1];
    const next = pieces[position + 1];
    const rawNext =
      next?.node.type.name === "raw" && !fromSource(piece, next)
        ? settled(next)
        : undefined;
    if (kept(piece)) {
      const fitsBefore =
        previous === undefined ||
        fromSource(previous, piece) ||
        staysApart(previous, piece);
      const fitsAfter = rawNext === undefined || staysApart(piece, rawNext);
      if (fitsBefore && fitsAfter) return;
    }
    piece.text = fittingText(previous, piece.node, settled(next));
    piece.fromFile = false;
  });
  const last = pieces.at(-1);
  if (last === undefined) return "";
  const lineEnding = source?.lineEnding ?? "\n";
  const written = (text: string): string =>
    lineEnding === "\n" ? text : text.replace(/\r?\n/g, lineEnding);
  const body = pieces.map((piece, position) => {
    const text = kept(piece) ? piece.text : written(piece.text);
    const previous = pieces[position - 1];
    if (previous === undefined)
      return (piece.index === 0 ? (source?.leading ?? "") : "") + text;
    const gap = fromSource(previous, piece)
      ? (source?.gaps[previous.index ?? 0] ?? "\n\n")
      : written(gapAfter(previous.text));
    return gap + text;
  });
  const keepsTrailing = last.index !== null && last.index === blocks.length - 1;
  return (
    body.join("") + (keepsTrailing ? (source?.trailing ?? "") : lineEnding)
  );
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
