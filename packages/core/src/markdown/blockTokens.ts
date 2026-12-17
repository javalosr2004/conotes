import MarkdownIt from "markdown-it";
import type {
  MarkdownIt as MarkdownParserEngine,
  StateCore,
  Token,
} from "markdown-it";
import { chartSpecSchema } from "@conotes/protocol";
import { calloutKinds } from "../schema/schema";

export interface LineRange {
  from: number;
  to: number;
}

export interface TokenGroup {
  tokens: Token[];
  range: LineRange;
  source: string;
}

export class TokenGroups {
  [key: PropertyKey]: unknown;
  groups: TokenGroup[] = [];
}

const supportedBlockTokens = new Set([
  "paragraph_open",
  "paragraph_close",
  "heading_open",
  "heading_close",
  "blockquote_open",
  "blockquote_close",
  "bullet_list_open",
  "bullet_list_close",
  "ordered_list_open",
  "ordered_list_close",
  "list_item_open",
  "list_item_close",
  "code_block",
  "fence",
  "hr",
  "html_block",
  "table_open",
  "table_close",
  "thead_open",
  "thead_close",
  "tbody_open",
  "tbody_close",
  "tr_open",
  "tr_close",
  "th_open",
  "th_close",
  "td_open",
  "td_close",
  "inline",
]);

const supportedInlineTokens = new Set([
  "text",
  "softbreak",
  "hardbreak",
  "code_inline",
  "em_open",
  "em_close",
  "strong_open",
  "strong_close",
  "s_open",
  "s_close",
  "link_open",
  "link_close",
  "image",
  "html_inline",
]);

const htmlMarkTags = new Map([
  ["strong", "strong"],
  ["em", "em"],
  ["s", "s"],
  ["code", "code_html"],
]);

const detailsOpen = /^<details>\s*<summary>([^<]*)<\/summary>\s*$/;
const calloutMarker = /^\[!([A-Za-z]+)\][ \t]*(\n|$)/;
const taskMarker = /^\[([ xX])\](?=[ \t]|$)/;

function isBlank(line: string | undefined): boolean {
  return line === undefined || /^[ \t]*$/.test(line);
}

const linkNormalizer = new MarkdownIt("zero");

export function normalizeHref(href: string): string {
  return linkNormalizer.normalizeLink(href);
}

export function linkTarget(href: string): "artifact" | "page" | null {
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(href)) return null;
  if (href.startsWith("/") || href.startsWith("#") || href === "") return null;
  const path = href.replace(/[?#].*$/, "").toLowerCase();
  if (path.endsWith(".md")) return "page";
  if (path.endsWith(".html") || path.endsWith(".svg")) return "artifact";
  return null;
}

export function framesInline(href: string): boolean {
  return (
    linkTarget(href) === "artifact" &&
    href
      .replace(/[?#].*$/, "")
      .toLowerCase()
      .endsWith(".html")
  );
}

function closingIndex(tokens: readonly Token[], open: number): number {
  let depth = 0;
  for (let i = open; i < tokens.length; i += 1) {
    depth += tokens[i]?.nesting ?? 0;
    if (depth === 0) return i;
  }
  return tokens.length - 1;
}

function isDetailsStart(token: Token | undefined): boolean {
  return (
    token?.type === "html_block" &&
    token.content.trimStart().startsWith("<details")
  );
}

function isDetailsClose(token: Token | undefined): boolean {
  return token?.type === "html_block" && token.content.trim() === "</details>";
}

function detailsCloseIndex(tokens: readonly Token[], open: number): number {
  const level = tokens[open]?.level;
  let depth = 0;
  for (let i = open; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token === undefined || token.level < (level ?? 0)) return -1;
    if (token.level !== level) continue;
    if (isDetailsStart(token)) depth += 1;
    else if (isDetailsClose(token)) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function everyTokenSupported(tokens: readonly Token[]): boolean {
  return tokens.every(
    (token) =>
      supportedBlockTokens.has(token.type) &&
      (token.children ?? []).every((child) =>
        supportedInlineTokens.has(child.type),
      ),
  );
}

function parseChart(source: string): boolean {
  try {
    const parsed: unknown = JSON.parse(source);
    return chartSpecSchema.safeParse(parsed).success;
  } catch {
    return false;
  }
}

function markTask(item: Token, inline: Token | undefined): void {
  if (inline?.type !== "inline") return;
  const match = taskMarker.exec(inline.content);
  const first = inline.children?.[0];
  if (match === null || first?.type !== "text") return;
  item.attrSet("checked", match[1] === " " ? "false" : "true");
  first.content = first.content.slice(3).replace(/^[ \t]/, "");
}

function convertHtmlMarks(state: StateCore, children: Token[]): Token[] {
  const opened: { tag: string; index: number }[] = [];
  const pairs = new Map<number, string>();
  children.forEach((child, index) => {
    if (child.type !== "html_inline") return;
    if (/^<br\s*\/?>$/i.test(child.content)) {
      pairs.set(index, "br");
      return;
    }
    const parts = /^<(\/?)(strong|em|s|code)>$/.exec(child.content);
    if (parts === null) return;
    const tag = parts[2] ?? "";
    if (parts[1] === "") {
      opened.push({ tag, index });
      return;
    }
    const match = opened.findLastIndex((open) => open.tag === tag);
    const open = opened[match];
    if (open === undefined) return;
    opened.length = match;
    pairs.set(open.index, tag);
    pairs.set(index, tag);
  });
  return children.map((child, index) => {
    const tag = pairs.get(index);
    if (tag === "br") return new state.Token("hardbreak", "br", 0);
    const type = tag === undefined ? undefined : htmlMarkTags.get(tag);
    if (type === undefined) return child;
    const closing = child.content.startsWith("</");
    return new state.Token(
      `${type}_${closing ? "close" : "open"}`,
      tag ?? "",
      closing ? -1 : 1,
    );
  });
}

export function createMarkdownTokenizer(): MarkdownParserEngine {
  const md = new MarkdownIt("commonmark", { html: true }).enable([
    "table",
    "strikethrough",
  ]);

  const rawToken = (state: StateCore, text: string): Token => {
    const token = new state.Token("raw", "", 0);
    token.content = text;
    return token;
  };

  const decodeEntities = (text: string): string =>
    text.replace(/&[#a-zA-Z0-9]+;/g, (entity) => md.utils.unescapeAll(entity));

  const fenceToken = (state: StateCore, token: Token): Token => {
    const language = token.info.trim().split(/\s+/)[0] ?? "";
    if (
      language === "svg" ||
      (language === "chart" && parseChart(token.content))
    ) {
      const block = new state.Token(language, "", 0);
      block.content = token.content;
      return block;
    }
    return token;
  };

  const imageOnlyParagraph = (state: StateCore, image: Token): Token | null => {
    const href = String(image.attrGet("src") ?? "");
    if (!framesInline(href) || image.attrGet("title") !== null) {
      return null;
    }
    const artifact = new state.Token("artifact", "", 0);
    artifact.attrSet("href", href);
    artifact.attrSet(
      "title",
      (image.children ?? []).map((child) => child.content).join(""),
    );
    artifact.attrSet("inline", "true");
    return artifact;
  };

  const linkOnlyParagraph = (
    state: StateCore,
    inline: Token | undefined,
  ): Token | null => {
    const children = inline?.children ?? [];
    const [first, second, third] = children;
    if (children.length === 1 && first?.type === "image") {
      return imageOnlyParagraph(state, first);
    }
    const labelled = children.length === 3 && second?.type === "text";
    const closing = labelled
      ? third
      : children.length === 2
        ? second
        : undefined;
    if (first?.type !== "link_open" || closing?.type !== "link_close")
      return null;
    const href = String(first.attrGet("href") ?? "");
    const target = linkTarget(href);
    if (target === null || first.attrGet("title") !== null) return null;
    const chip = new state.Token(
      target === "page" ? "page_chip" : "artifact",
      "",
      0,
    );
    chip.attrSet("href", href);
    chip.attrSet("title", labelled ? second.content : "");
    return chip;
  };

  const toggleOpenTokens = (state: StateCore, summary: string): Token[] => {
    const inline = new state.Token("inline", "", 0);
    const text = new state.Token("text", "", 0);
    text.content = decodeEntities(summary);
    inline.children = text.content === "" ? [] : [text];
    return [
      new state.Token("toggle_open", "", 1),
      new state.Token("toggle_summary_open", "", 1),
      inline,
      new state.Token("toggle_summary_close", "", -1),
    ];
  };

  const calloutTokens = (
    state: StateCore,
    tokens: Token[],
    open: number,
  ): number => {
    const inline = tokens[open + 2];
    if (
      tokens[open + 1]?.type !== "paragraph_open" ||
      inline?.type !== "inline"
    ) {
      return -1;
    }
    const kind = calloutMarker.exec(inline.content)?.[1]?.toLowerCase();
    const calloutKind = calloutKinds.find((candidate) => candidate === kind);
    if (calloutKind === undefined) return -1;
    const close = closingIndex(tokens, open);
    const callout = new state.Token("callout_open", "", 1);
    callout.attrSet("kind", calloutKind);
    tokens[open] = callout;
    tokens[close] = new state.Token("callout_close", "", -1);
    const children = inline.children ?? [];
    const breakAt = children.findIndex((child) => child.type === "softbreak");
    if (breakAt === -1) tokens.splice(open + 1, 3);
    else inline.children = children.slice(breakAt + 1);
    return close;
  };

  const convertTokens = (
    state: StateCore,
    input: readonly Token[],
  ): Token[] => {
    const tokens = input.slice();
    const result: Token[] = [];
    for (let i = 0; i < tokens.length; i += 1) {
      const token = tokens[i];
      if (token === undefined) continue;
      if (token.type === "html_block") {
        const summary = detailsOpen.exec(token.content);
        const close = summary === null ? -1 : detailsCloseIndex(tokens, i);
        if (summary !== null && close !== -1) {
          result.push(...toggleOpenTokens(state, summary[1] ?? ""));
          result.push(...convertTokens(state, tokens.slice(i + 1, close)));
          result.push(new state.Token("toggle_close", "", -1));
          i = close;
        } else {
          result.push(
            rawToken(
              state,
              token.content
                .replace(/^[ \t]+/, "")
                .replace(/(?:\n[ \t]*)*\n$/, ""),
            ),
          );
        }
      } else if (token.type === "fence") {
        result.push(fenceToken(state, token));
      } else if (token.type === "blockquote_open") {
        calloutTokens(state, tokens, i);
        result.push(tokens[i] ?? token);
      } else if (token.type === "list_item_open") {
        markTask(token, tokens[i + 2]);
        result.push(token);
      } else if (token.type === "paragraph_open") {
        const chip = linkOnlyParagraph(state, tokens[i + 1]);
        if (chip === null) result.push(token);
        else {
          result.push(chip);
          i += 2;
        }
      } else {
        if (token.type === "inline" && token.children !== null) {
          token.children = convertHtmlMarks(state, token.children);
        }
        result.push(token);
      }
    }
    return result;
  };

  md.core.ruler.push("conotes_blocks", (state) => {
    const lines = state.src.split("\n");
    const groups: TokenGroup[] = [];
    let line = 0;
    const sourceOf = (range: LineRange): string =>
      lines.slice(range.from, range.to).join("\n");
    const trimmed = (from: number, to: number, keep = from): LineRange => {
      let end = to;
      while (end > keep && isBlank(lines[end - 1])) end -= 1;
      return { from, to: end };
    };
    const addRaw = (range: LineRange): void => {
      const source = sourceOf(range);
      groups.push({ tokens: [rawToken(state, source)], range, source });
    };
    const coverUntil = (start: number): void => {
      let from = line;
      while (from < start && isBlank(lines[from])) from += 1;
      if (from < start) addRaw(trimmed(from, start));
    };
    const tokens = state.tokens;
    let i = 0;
    while (i < tokens.length) {
      const token = tokens[i];
      if (token === undefined) break;
      const details = detailsOpen.test(token.content)
        ? detailsCloseIndex(tokens, i)
        : -1;
      const end =
        token.type === "html_block" && details !== -1
          ? details
          : token.nesting === 1
            ? closingIndex(tokens, i)
            : i;
      const startLine = token.map?.[0] ?? line;
      const endLine = tokens[end]?.map?.[1] ?? token.map?.[1] ?? startLine;
      coverUntil(startLine);
      const group = tokens.slice(i, end + 1);
      if (everyTokenSupported(group)) {
        const fenceEnd = Math.max(
          startLine,
          ...group
            .filter((part) => part.type === "fence")
            .map((part) => part.map?.[1] ?? 0),
        );
        const range = trimmed(startLine, endLine, fenceEnd);
        groups.push({
          tokens: convertTokens(state, group),
          range,
          source: sourceOf(range),
        });
      } else {
        addRaw(trimmed(startLine, endLine));
      }
      line = endLine;
      i = end + 1;
    }
    coverUntil(lines.length);
    state.tokens = [];
    if (state.env instanceof TokenGroups) state.env.groups = groups;
  });

  return md;
}

export class GroupTokens {
  constructor(readonly tokens: Token[]) {}
}

export function createGroupFeeder(): MarkdownParserEngine {
  const feeder = new MarkdownIt("zero");
  feeder.core.ruler.disable(
    ["normalize", "block", "inline", "text_join"],
    true,
  );
  feeder.core.ruler.push("conotes_group", (state) => {
    if (state.env instanceof GroupTokens) state.tokens = state.env.tokens;
  });
  return feeder;
}
