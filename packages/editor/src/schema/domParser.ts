import { DOMParser } from "prosemirror-model";
import type { TagParseRule } from "prosemirror-model";
import { calloutKinds, schema } from "@conotes/core";
import { chartSpecSchema } from "@conotes/protocol";

function chartFromJSON(text: string): unknown {
  try {
    const parsed = chartSpecSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function cellAlign(dom: HTMLElement): { align: string | null } {
  const align = dom.style.textAlign;
  return {
    align:
      align === "left" || align === "right" || align === "center"
        ? align
        : null,
  };
}

function checkedOf(dom: HTMLElement): { checked: boolean | null } {
  const marked = dom.getAttribute("data-checked");
  if (marked !== null) return { checked: marked === "true" };
  const box = dom.querySelector("input[type=checkbox]");
  if (box instanceof HTMLInputElement) return { checked: box.checked };
  return { checked: null };
}

function codeLanguage(dom: HTMLElement): { language: string } {
  const marked = dom.getAttribute("data-language");
  if (marked !== null) return { language: marked };
  const className = dom.querySelector("code")?.className ?? "";
  return { language: /language-(\S+)/.exec(className)?.[1] ?? "" };
}

const headingRules: TagParseRule[] = [1, 2, 3, 4, 5, 6].map((level) => ({
  tag: `h${level}`,
  node: "heading",
  attrs: { level },
}));

const rules: TagParseRule[] = [
  { tag: "p", node: "paragraph" },
  ...headingRules,
  { tag: "blockquote", node: "blockquote" },
  {
    tag: "aside[data-callout]",
    node: "callout",
    getAttrs: (dom) => {
      const marked = dom.getAttribute("data-callout");
      return { kind: calloutKinds.find((kind) => kind === marked) ?? "note" };
    },
    contentElement: (dom) =>
      dom.querySelector<HTMLElement>(".callout-body") ?? dom,
  },
  { tag: "ul", node: "bullet_list" },
  {
    tag: "ol",
    node: "ordered_list",
    getAttrs: (dom) => ({
      order: Number(dom.getAttribute("start") ?? "1") || 1,
    }),
  },
  { tag: "li", node: "list_item", getAttrs: checkedOf },
  {
    tag: "pre[data-svg]",
    node: "svg",
    preserveWhitespace: "full",
    priority: 60,
  },
  { tag: "pre.raw", node: "raw", preserveWhitespace: "full", priority: 60 },
  {
    tag: "pre",
    node: "code_block",
    preserveWhitespace: "full",
    getAttrs: codeLanguage,
  },
  { tag: "hr", node: "horizontal_rule" },
  { tag: "details", node: "toggle" },
  { tag: "summary", node: "toggle_summary" },
  {
    tag: "div[data-chart]",
    node: "chart",
    getAttrs: (dom) => {
      const spec = chartFromJSON(dom.getAttribute("data-chart") ?? "");
      return spec === null ? false : { spec };
    },
  },
  {
    tag: "div[data-artifact]",
    node: "artifact",
    getAttrs: (dom) => ({
      href: dom.getAttribute("data-artifact") ?? "",
      title: dom.getAttribute("data-title") ?? "",
    }),
  },
  {
    tag: "a[data-page-chip]",
    node: "page_chip",
    priority: 60,
    getAttrs: (dom) => ({
      href: dom.getAttribute("href") ?? "",
      title: dom.getAttribute("data-title") ?? "",
    }),
  },
  { tag: "table", node: "table" },
  { tag: "tr", node: "table_row" },
  { tag: "th", node: "table_header", getAttrs: cellAlign },
  { tag: "td", node: "table_cell", getAttrs: cellAlign },
  {
    tag: "img[src]",
    node: "image",
    getAttrs: (dom) => ({
      src: dom.getAttribute("src") ?? "",
      alt: dom.getAttribute("alt") ?? "",
      title: dom.getAttribute("title"),
    }),
  },
  { tag: "br", node: "hard_break" },
  {
    tag: "span.inline-html",
    node: "inline_html",
    getAttrs: (dom) => ({ html: dom.getAttribute("data-html") ?? "" }),
  },
  {
    tag: "a[href]",
    mark: "link",
    getAttrs: (dom) => ({
      href: dom.getAttribute("href") ?? "",
      title: dom.getAttribute("title"),
    }),
  },
  { tag: "strong", mark: "strong" },
  {
    tag: "b",
    mark: "strong",
    getAttrs: (dom) => (dom.style.fontWeight === "normal" ? false : null),
  },
  { tag: "em", mark: "em" },
  { tag: "i", mark: "em" },
  { tag: "s", mark: "strike" },
  { tag: "del", mark: "strike" },
  { tag: "strike", mark: "strike" },
  { tag: "code", mark: "code" },
];

export const domParser = new DOMParser(schema, rules);
