import { Fragment, Mark } from "prosemirror-model";
import type { Node, NodeType } from "prosemirror-model";
import { chartSpecSchema } from "@conotes/protocol";
import type { ChartSpec } from "@conotes/protocol";
import { emptyChart, schema } from "../schema/schema";
import { framesInline, linkTarget, normalizeHref } from "./blockTokens";
import { shownInline } from "./inlineArtifacts";

const containersNeedingContent = new Set([
  "doc",
  "list_item",
  "blockquote",
  "callout",
]);

function nodeType(name: string): NodeType {
  const type = schema.nodes[name];
  if (type === undefined) throw new Error(`Unknown node type ${name}`);
  return type;
}

function stringAttr(node: Node, name: string): string {
  const value: unknown = node.attrs[name];
  return typeof value === "string" ? value : "";
}

function cleanMark(mark: Mark): Mark {
  if (mark.type.name !== "link") return mark;
  const href: unknown = mark.attrs.href;
  const title: unknown = mark.attrs.title;
  return mark.type.create({
    href: normalizeHref(typeof href === "string" ? href : ""),
    title: typeof title === "string" && title !== "" ? title : null,
  });
}

function cleanMarks(parent: Node, child: Node): readonly Mark[] {
  const own = child.isText ? child.marks : child.type.allowedMarks(child.marks);
  let set: readonly Mark[] = Mark.none;
  for (const mark of parent.type.allowedMarks(own))
    set = cleanMark(mark).addToSet(set);
  return set;
}

function cleanInlineNode(child: Node, marks: readonly Mark[]): Node {
  if (child.type.name !== "image") return child.mark(marks);
  const src: unknown = child.attrs.src;
  const title: unknown = child.attrs.title;
  return child.type.create(
    {
      src: normalizeHref(typeof src === "string" ? src : ""),
      alt: String(child.attrs.alt ?? ""),
      title: typeof title === "string" && title !== "" ? title : null,
    },
    null,
    marks,
  );
}

const tableCells = new Set(["table_cell", "table_header"]);

function isBreak(node: Node | undefined): boolean {
  return node?.type.name === "hard_break";
}

function isPlainText(node: Node): boolean {
  return node.isText && !node.marks.some((mark) => mark.type.name === "code");
}

function trimLineEdges(children: Node[], edge: string): Node[] {
  const start = new RegExp(`^${edge}+`);
  const end = new RegExp(`${edge}+$`);
  let current = children;
  for (;;) {
    const next: Node[] = [];
    current.forEach((child, index) => {
      if (!isPlainText(child)) {
        next.push(child);
        return;
      }
      let text = child.text ?? "";
      if (index === 0 || isBreak(current[index - 1])) {
        text = text.replace(start, "");
      }
      if (index === current.length - 1 || isBreak(current[index + 1])) {
        text = text.replace(end, "");
      }
      if (text !== "") next.push(schema.text(text, child.marks));
    });
    while (isBreak(next.at(-1))) next.pop();
    const same =
      next.length === current.length &&
      next.every((child, index) => child.eq(current[index] ?? child));
    if (same) return next;
    current = next;
  }
}

function normalizeInline(parent: Node): Fragment {
  const children: Node[] = [];
  parent.forEach((child) => {
    const marks = cleanMarks(parent, child);
    if (!child.isText) {
      children.push(cleanInlineNode(child, marks));
      return;
    }
    const coded = marks.some((mark) => mark.type.name === "code");
    const text = child.text ?? "";
    children.push(schema.text(coded ? text.replace(/\n/g, " ") : text, marks));
  });
  const edge = tableCells.has(parent.type.name) ? "\\s" : "[ \\t]";
  return Fragment.fromArray(trimLineEdges(children, edge));
}

export function canonicalChart(spec: unknown): ChartSpec {
  const parsed = chartSpecSchema.safeParse(spec);
  if (!parsed.success) return { ...emptyChart, data: [] };
  const { type, title, unit, data } = parsed.data;
  return {
    type,
    title,
    unit,
    data: data.map(({ label, value }) => ({ label, value })),
  };
}

function artifactFromImage(only: Node | null): Node | null {
  if (only?.type.name !== "image" || only.marks.length > 0) return null;
  const src = stringAttr(only, "src");
  if (only.attrs.title !== null || !framesInline(src)) return null;
  return nodeType("artifact").create({
    href: src,
    title: stringAttr(only, "alt"),
    inline: true,
  });
}

function chipFromParagraph(content: Fragment): Node | null {
  const only = content.childCount === 1 ? content.firstChild : null;
  const embedded = artifactFromImage(only);
  if (embedded !== null) return embedded;
  const link =
    only?.isText === true && only.marks.length === 1
      ? only.marks[0]
      : undefined;
  if (only === null || link?.type.name !== "link" || link.attrs.title !== null)
    return null;
  const href: unknown = link.attrs.href;
  const target = typeof href === "string" ? linkTarget(href) : null;
  if (target === null) return null;
  return nodeType(target === "page" ? "page_chip" : "artifact").create({
    href,
    title: only.text,
  });
}

function normalizeTable(table: Node): Node {
  let width = 1;
  table.forEach((row) => {
    width = Math.max(width, row.childCount);
  });
  const aligns: unknown[] = [];
  table.firstChild?.forEach((cell) => aligns.push(cell.attrs.align));
  const rows: Node[] = [];
  table.forEach((row, _offset, rowIndex) => {
    const type = nodeType(rowIndex === 0 ? "table_header" : "table_cell");
    const cells: Node[] = [];
    for (let column = 0; column < width; column += 1) {
      const cell = column < row.childCount ? row.child(column) : null;
      const content = cell === null ? Fragment.empty : normalizeInline(cell);
      cells.push(type.create({ align: aligns[column] ?? null }, content));
    }
    rows.push(nodeType("table_row").create(null, cells));
  });
  return table.type.create(null, rows);
}

function normalizeCodeBlock(node: Node): Node {
  const language = stringAttr(node, "language").trim();
  const word = language.split(/\s+/)[0] ?? "";
  const text = node.textContent;
  if (word === "svg") return nodeType("svg").create(null, node.content);
  if (word === "chart") {
    try {
      const parsed: unknown = JSON.parse(text);
      if (chartSpecSchema.safeParse(parsed).success) {
        return nodeType("chart").create({ spec: canonicalChart(parsed) });
      }
    } catch {
      return node.type.create({ language }, node.content);
    }
  }
  return node.type.create({ language }, node.content);
}

function normalizeChildren(parent: Node): Node[] {
  const children: Node[] = [];
  parent.forEach((child, _offset, index) => {
    const normalized =
      parent.type.name === "toggle" && index === 0
        ? child
        : normalizeBlock(child);
    if (normalized !== null) children.push(normalized);
  });
  if (children.length === 0 && containersNeedingContent.has(parent.type.name)) {
    children.push(nodeType("paragraph").create());
  }
  return children;
}

function boundedInteger(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  const number =
    typeof value === "number" && Number.isFinite(value)
      ? Math.trunc(value)
      : fallback;
  return Math.min(max, Math.max(min, number));
}

function normalizeLink(node: Node): Node | null {
  const href = normalizeHref(stringAttr(node, "href"));
  const title = stringAttr(node, "title");
  const target = linkTarget(href);
  if (target === "page") {
    return nodeType("page_chip").create({ href, title });
  }
  if (target === "artifact") {
    const artifact = nodeType("artifact").create({ href, title });
    return node.attrs.inline === true ? shownInline(artifact) : artifact;
  }
  const link = schema.marks.link.create({ href, title: null });
  const label = title.trim() === "" ? href || "link" : title;
  return normalizeBlock(
    nodeType("paragraph").create(null, schema.text(label, [link])),
  );
}

export function normalizeBlock(node: Node): Node | null {
  switch (node.type.name) {
    case "paragraph": {
      const content = normalizeInline(node);
      if (content.size === 0) return null;
      return chipFromParagraph(content) ?? node.type.create(null, content);
    }
    case "heading":
      return node.type.create(
        { level: boundedInteger(node.attrs.level, 1, 6, 1) },
        normalizeInline(node),
      );
    case "code_block":
      return normalizeCodeBlock(node);
    case "chart":
      return node.type.create({ spec: canonicalChart(node.attrs.spec) });
    case "table":
      return normalizeTable(node);
    case "list_item": {
      const children = normalizeChildren(node);
      const checked: unknown = node.attrs.checked;
      const task =
        children[0]?.type.name === "paragraph" && typeof checked === "boolean";
      return node.type.create({ checked: task ? checked : null }, children);
    }
    case "ordered_list":
      return node.type.create(
        { order: boundedInteger(node.attrs.order, 0, 999999999, 1) },
        normalizeChildren(node),
      );
    case "callout":
      return node.type.create(
        { kind: stringAttr(node, "kind") || "note" },
        normalizeChildren(node),
      );
    case "artifact":
    case "page_chip":
      return normalizeLink(node);
    case "svg":
    case "raw":
    case "horizontal_rule":
      return node;
    default:
      return node.type.create(node.attrs, normalizeChildren(node));
  }
}

export function normalizeDoc(doc: Node): Node {
  return doc.type.create(null, normalizeChildren(doc));
}
