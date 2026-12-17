import type { Token } from "markdown-it";
import type { Node } from "prosemirror-model";
import { MarkdownParser } from "prosemirror-markdown";
import { chartSpecSchema } from "@conotes/protocol";
import { schema } from "../schema/schema";
import {
  GroupTokens,
  TokenGroups,
  createGroupFeeder,
  createMarkdownTokenizer,
} from "./blockTokens";
import type { TokenGroup } from "./blockTokens";
import { normalizeBlock } from "./normalize";
import { serializeBlock } from "./serialize.hot";

export interface SourceBlock {
  node: Node;
  text: string;
}

export interface MarkdownSource {
  doc: Node;
  leading: string;
  blocks: SourceBlock[];
  gaps: string[];
  trailing: string;
  lineEnding: "\n" | "\r\n";
}

function lineEndingOf(body: string): "\n" | "\r\n" {
  return /\r?\n/.exec(body)?.[0] === "\r\n" ? "\r\n" : "\n";
}

function cellAlign(token: Token): string | null {
  const style = String(token.attrGet("style") ?? "");
  const match = /text-align:(left|right|center)/.exec(style);
  return match?.[1] ?? null;
}

function imageAlt(token: Token): string {
  let alt = "";
  for (const child of token.children ?? []) alt += child.content;
  return alt;
}

function chartSpec(token: Token): unknown {
  const parsed: unknown = JSON.parse(token.content);
  return chartSpecSchema.parse(parsed);
}

const tokenizer = createMarkdownTokenizer();

const parser = new MarkdownParser(schema, createGroupFeeder(), {
  paragraph: { block: "paragraph" },
  heading: {
    block: "heading",
    getAttrs: (token) => ({ level: Number(token.tag.slice(1)) }),
  },
  blockquote: { block: "blockquote" },
  callout: {
    block: "callout",
    getAttrs: (token) => ({ kind: token.attrGet("kind") }),
  },
  bullet_list: { block: "bullet_list" },
  ordered_list: {
    block: "ordered_list",
    getAttrs: (token) => ({ order: Number(token.attrGet("start") ?? "1") }),
  },
  list_item: {
    block: "list_item",
    getAttrs: (token) => {
      const checked = token.attrGet("checked");
      return { checked: checked === null ? null : checked === "true" };
    },
  },
  code_block: { block: "code_block", noCloseToken: true },
  fence: {
    block: "code_block",
    noCloseToken: true,
    getAttrs: (token) => ({ language: token.info.trim() }),
  },
  hr: { node: "horizontal_rule" },
  toggle: { block: "toggle" },
  toggle_summary: { block: "toggle_summary" },
  chart: { node: "chart", getAttrs: (token) => ({ spec: chartSpec(token) }) },
  svg: { block: "svg", noCloseToken: true },
  artifact: {
    node: "artifact",
    getAttrs: (token) => ({
      href: token.attrGet("href"),
      title: token.attrGet("title"),
      inline: token.attrGet("inline") === "true",
    }),
  },
  page_chip: {
    node: "page_chip",
    getAttrs: (token) => ({
      href: token.attrGet("href"),
      title: token.attrGet("title"),
    }),
  },
  table: { block: "table" },
  thead: { ignore: true },
  tbody: { ignore: true },
  tr: { block: "table_row" },
  th: {
    block: "table_header",
    getAttrs: (token) => ({ align: cellAlign(token) }),
  },
  td: {
    block: "table_cell",
    getAttrs: (token) => ({ align: cellAlign(token) }),
  },
  raw: { block: "raw", noCloseToken: true },
  image: {
    node: "image",
    getAttrs: (token) => ({
      src: token.attrGet("src"),
      title: token.attrGet("title"),
      alt: imageAlt(token),
    }),
  },
  hardbreak: { node: "hard_break" },
  html_inline: {
    node: "inline_html",
    getAttrs: (token) => ({ html: token.content }),
  },
  em: { mark: "em" },
  strong: { mark: "strong" },
  s: { mark: "strike" },
  link: {
    mark: "link",
    getAttrs: (token) => ({
      href: token.attrGet("href"),
      title: token.attrGet("title"),
    }),
  },
  code_inline: { mark: "code", noCloseToken: true },
  code_html: { mark: "code" },
});

function lineBounds(text: string): { starts: number[]; ends: number[] } {
  const starts = [0];
  const ends: number[] = [];
  const breaks = /\r\n|\r|\n/g;
  for (
    let match = breaks.exec(text);
    match !== null;
    match = breaks.exec(text)
  ) {
    ends.push(match.index);
    starts.push(match.index + match[0].length);
  }
  ends.push(text.length);
  return { starts, ends };
}

const nodeNameByToken: Partial<Record<string, string>> = {
  fence: "code_block",
  hr: "horizontal_rule",
};

function expectedNodeName(tokens: readonly Token[]): string {
  const type = tokens[0]?.type ?? "";
  return nodeNameByToken[type] ?? type.replace(/_open$/, "");
}

function expectedTextLength(tokens: readonly Token[]): number {
  let length = 0;
  for (const token of tokens) {
    if (token.type === "inline") {
      for (const child of token.children ?? []) {
        if (child.type === "text" || child.type === "code_inline")
          length += child.content.length;
        else if (child.type === "softbreak") length += 1;
      }
    } else if (
      token.nesting === 0 &&
      token.type !== "hr" &&
      token.type !== "chart"
    ) {
      if (token.type !== "artifact" && token.type !== "page_chip") {
        length += token.content.replace(/\n$/, "").length;
      }
    }
  }
  return length;
}

function rawNode(source: string): Node {
  return schema.nodes.raw.create(
    null,
    source === "" ? null : schema.text(source),
  );
}

function parsedGroup(group: TokenGroup): Node | null {
  try {
    const doc = parser.parse("", new GroupTokens(group.tokens));
    const node = doc.childCount === 1 ? doc.firstChild : null;
    const faithful =
      node !== null &&
      node.type.name === expectedNodeName(group.tokens) &&
      node.textContent.length === expectedTextLength(group.tokens);
    return faithful ? normalizeBlock(node) : null;
  } catch {
    return null;
  }
}

function containsHtml(node: Node): boolean {
  let found = false;
  node.descendants((child) => {
    if (child.type.name === "inline_html") found = true;
    return !found;
  });
  return found;
}

function readsBack(node: Node): boolean {
  return [false, true].some((html) => {
    const env = new TokenGroups();
    tokenizer.parse(serializeBlock(node, null, html), env);
    const group = env.groups[0];
    return (
      env.groups.length === 1 &&
      group !== undefined &&
      parsedGroup(group)?.eq(node) === true
    );
  });
}

function groupNode(group: TokenGroup): Node {
  const node = parsedGroup(group);
  if (node === null || (containsHtml(node) && !readsBack(node)))
    return rawNode(group.source);
  return node;
}

function emptyBody(body: string): MarkdownSource {
  const paragraph = schema.nodes.paragraph.create();
  const doc = schema.topNodeType.create(null, paragraph);
  return {
    doc,
    leading: "",
    blocks: [{ node: paragraph, text: body }],
    gaps: [],
    trailing: "",
    lineEnding: lineEndingOf(body),
  };
}

export function parseMarkdown(body: string): MarkdownSource {
  const env = new TokenGroups();
  tokenizer.parse(body, env);
  if (env.groups.length === 0) return emptyBody(body);
  const { starts, ends } = lineBounds(body);
  const blocks: SourceBlock[] = [];
  const gaps: string[] = [];
  let previousEnd = 0;
  let leading = "";
  for (let index = 0; index < env.groups.length; index += 1) {
    const group = env.groups[index];
    if (group === undefined) break;
    if (group.range.to <= group.range.from)
      throw new Error(`Block ${index} has no source lines`);
    const start = starts[group.range.from] ?? body.length;
    const end = ends[group.range.to - 1] ?? body.length;
    if (index === 0) leading = body.slice(0, start);
    else gaps.push(body.slice(previousEnd, start));
    blocks.push({ node: groupNode(group), text: body.slice(start, end) });
    previousEnd = end;
  }
  const doc = schema.topNodeType.create(
    null,
    blocks.map((block) => block.node),
  );
  return {
    doc,
    leading,
    blocks,
    gaps,
    trailing: body.slice(previousEnd),
    lineEnding: lineEndingOf(body),
  };
}
