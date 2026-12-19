import { wikiTarget } from "./wikiLinks";
import type { Mark, Node } from "prosemirror-model";
import { MarkdownSerializer } from "prosemirror-markdown";
import type { MarkdownSerializerState } from "prosemirror-markdown";

type MarkSerializerSpec = ConstructorParameters<
  typeof MarkdownSerializer
>[1][string];

const extraEscapes = /[<|]|&(?=#?[a-zA-Z0-9]+;)/g;
const htmlBreakParents = new Set(["heading", "table_header", "table_cell"]);
const tableCells = new Set(["table_header", "table_cell"]);

function stringAttr(node: Node | Mark, name: string): string | null {
  const value: unknown = node.attrs[name];
  return typeof value === "string" ? value : null;
}

const entityStart = /&(?=#?[a-zA-Z0-9]+;)/g;

export function linkDestination(href: string, title: string | null): string {
  const destination =
    href !== "" && /^[^\s<>()\\]*$/.test(href)
      ? href.replace(entityStart, "\\&")
      : `<${href.replace(/[<>\\]/g, "\\$&").replace(entityStart, "\\&")}>`;
  if (title === null || title === "") return destination;
  const escapedTitle = title
    .replace(/["\\]/g, "\\$&")
    .replace(entityStart, "\\&");
  return `${destination} "${escapedTitle}"`;
}

export function escapeText(text: string): string {
  return text
    .replace(/[\\`*_[\]~]/g, "\\$&")
    .replace(extraEscapes, "\\$&")
    .replace(/\n/g, "&#10;");
}

function codeFence(text: string): { fence: string; pad: string } {
  let longest = 0;
  for (const run of text.match(/`+/g) ?? []) {
    longest = Math.max(longest, run.length);
  }
  const padded =
    text.startsWith("`") ||
    text.endsWith("`") ||
    (text.startsWith(" ") && text.endsWith(" ") && /[^ ]/.test(text));
  return { fence: "`".repeat(longest + 1), pad: padded ? " " : "" };
}

function escapeLineStart(escaped: string): string {
  return escaped.replace(/^[-+=>#]/, "\\$&").replace(/^(\d+)([.)])/, "$1\\$2");
}

function renderInline(state: MarkdownSerializerState, node: Node): void {
  state.renderInline(node);
}

function escapeCode(
  state: MarkdownSerializerState,
  node: Node,
  parent: Node,
): void {
  const text = node.text ?? "";
  state.text(
    tableCells.has(parent.type.name) ? text.replace(/\|/g, "\\|") : text,
    false,
  );
}

function isCode(node: Node): boolean {
  return node.marks.some((mark) => mark.type.name === "code");
}

const markdownNodes = {
  paragraph: renderInline,
  heading: renderInline,
  table_header: renderInline,
  table_cell: renderInline,
  text(
    state: MarkdownSerializerState,
    node: Node,
    parent: Node,
    index: number,
  ): void {
    if (isCode(node)) {
      escapeCode(state, node, parent);
      return;
    }
    const wiki = node.marks.find(
      (mark) =>
        mark.type.name === "link" &&
        wikiTarget(stringAttr(mark, "href") ?? "") !== null,
    );
    if (wiki !== undefined) {
      const text = node.text ?? "";
      state.text(
        wikiHasAlias(wiki, parent, index) ? escapeText(text) : text,
        false,
      );
      return;
    }
    const previous = index > 0 ? parent.child(index - 1) : null;
    const atLineStart =
      previous === null || previous.type.name === "hard_break";
    const escaped = escapeText(node.text ?? "");
    state.text(atLineStart ? escapeLineStart(escaped) : escaped, false);
  },
  image(state: MarkdownSerializerState, node: Node, parent: Node): void {
    const target = wikiTarget(stringAttr(node, "src") ?? "");
    if (target !== null) {
      const label = stringAttr(node, "alt") ?? target;
      const pipe = tableCells.has(parent.type.name) ? "\\|" : "|";
      state.write(
        `![[${target}${label === target ? "" : pipe + label.replace(/\|/g, pipe)}]]`,
      );
      return;
    }
    const alt = escapeText(stringAttr(node, "alt") ?? "");
    const src = stringAttr(node, "src") ?? "";
    state.write(
      `![${alt}](${linkDestination(src, stringAttr(node, "title"))})`,
    );
  },
  hard_break(
    state: MarkdownSerializerState,
    _node: Node,
    parent: Node,
    index: number,
  ): void {
    const next = index + 1 < parent.childCount ? parent.child(index + 1) : null;
    const html =
      htmlBreakParents.has(parent.type.name) ||
      next?.type.name === "inline_html";
    state.write(html ? "<br>" : "\\\n");
  },
  inline_html(state: MarkdownSerializerState, node: Node): void {
    state.write(stringAttr(node, "html") ?? "");
  },
};

function wikiHasAlias(mark: Mark, parent: Node, index: number): boolean {
  let start = index;
  while (start > 0 && mark.isInSet(parent.child(start - 1).marks)) start -= 1;
  let label = "";
  let formatted = false;
  for (let at = start; at < parent.childCount; at += 1) {
    const child = parent.child(at);
    if (!mark.isInSet(child.marks)) break;
    label += child.textContent;
    if (child.marks.some((other) => other.type.name !== "link"))
      formatted = true;
  }
  return formatted || label !== wikiTarget(stringAttr(mark, "href") ?? "");
}

const link: MarkSerializerSpec = {
  open: (_state, mark, parent, index) => {
    const target = wikiTarget(stringAttr(mark, "href") ?? "");
    if (target === null) return "[";
    const pipe = tableCells.has(parent.type.name) ? "\\|" : "|";
    return wikiHasAlias(mark, parent, index) ? `[[${target}${pipe}` : "[[";
  },
  close: (_state, mark) =>
    wikiTarget(stringAttr(mark, "href") ?? "") === null
      ? `](${linkDestination(stringAttr(mark, "href") ?? "", stringAttr(mark, "title"))})`
      : "]]",
};

const code: MarkSerializerSpec = {
  open: (_state, _mark, parent, index) => {
    const { fence, pad } = codeFence(parent.child(index).text ?? "");
    return fence + pad;
  },
  close: (_state, _mark, parent, index) => {
    const { fence, pad } = codeFence(parent.child(index - 1).text ?? "");
    return pad + fence;
  },
};

function delimited(
  open: string,
  close: string,
  expel: boolean,
): MarkSerializerSpec {
  return { open, close, mixable: true, expelEnclosingWhitespace: expel };
}

const htmlNodes = {
  ...markdownNodes,
  text(
    state: MarkdownSerializerState,
    node: Node,
    parent: Node,
    index: number,
  ): void {
    markdownNodes.text(
      state,
      node.mark(node.marks.filter((mark) => mark.type.name !== "code")),
      parent,
      index,
    );
  },
};

const markdownMarks = {
  link,
  strong: delimited("**", "**", true),
  em: delimited("*", "*", true),
  strike: delimited("~~", "~~", true),
  code,
};

const htmlMarks = {
  link,
  strong: delimited("<strong>", "</strong>", false),
  em: delimited("<em>", "</em>", false),
  strike: delimited("<s>", "</s>", false),
  code: delimited("<code>", "</code>", false),
};

const options = {
  escapeExtraCharacters: extraEscapes,
  hardBreakNodeName: "hard_break",
};
const markdownSerializer = new MarkdownSerializer(
  markdownNodes,
  markdownMarks,
  options,
);
const htmlSerializer = new MarkdownSerializer(htmlNodes, htmlMarks, options);

export function serializeInline(textblock: Node, html: boolean): string {
  const wrapper = textblock.type.schema.topNodeType.create(null, textblock);
  return (html ? htmlSerializer : markdownSerializer).serialize(wrapper);
}
