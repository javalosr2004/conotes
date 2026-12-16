import { DOMSerializer } from "prosemirror-model";
import type { DOMOutputSpec, Mark, Node } from "prosemirror-model";
import { checkedAttr, fileName, numberAttr, stringAttr } from "./attrs";

type NodeToDOM = (node: Node) => DOMOutputSpec;
type MarkToDOM = (mark: Mark) => DOMOutputSpec;

export const calloutLabels: Record<string, string> = {
  note: "Note",
  tip: "Tip",
  important: "Important",
  warning: "Warning",
  caution: "Caution",
};

function cellDOM(tag: string): NodeToDOM {
  return (node) => {
    const align = stringAttr(node.attrs, "align");
    return [tag, align === "" ? {} : { style: `text-align: ${align}` }, 0];
  };
}

export function pageTitle(href: string, title: string): string {
  return title !== "" ? title : fileName(href).replace(/\.md$/i, "");
}

export const nodeDOM: Record<string, NodeToDOM> = {
  paragraph: () => ["p", 0],
  heading: (node) => [`h${numberAttr(node.attrs, "level", 1)}`, 0],
  blockquote: () => ["blockquote", 0],
  callout: (node) => {
    const kind = stringAttr(node.attrs, "kind");
    return [
      "aside",
      { class: "callout", "data-callout": kind },
      [
        "div",
        { class: "callout-label", contenteditable: "false" },
        calloutLabels[kind] ?? kind,
      ],
      ["div", { class: "callout-body" }, 0],
    ];
  },
  bullet_list: () => ["ul", 0],
  ordered_list: (node) => {
    const order = numberAttr(node.attrs, "order", 1);
    return ["ol", order === 1 ? {} : { start: String(order) }, 0];
  },
  list_item: (node) => {
    const checked = checkedAttr(node.attrs);
    return checked === null
      ? ["li", 0]
      : ["li", { "data-checked": String(checked) }, 0];
  },
  code_block: (node) => [
    "pre",
    { "data-language": stringAttr(node.attrs, "language") },
    ["code", 0],
  ],
  horizontal_rule: () => ["hr"],
  toggle: () => ["details", 0],
  toggle_summary: () => ["summary", 0],
  chart: (node) => ["div", { "data-chart": JSON.stringify(node.attrs.spec) }],
  svg: () => ["pre", { "data-svg": "" }, ["code", 0]],
  artifact: (node) => {
    const href = stringAttr(node.attrs, "href");
    const title = stringAttr(node.attrs, "title");
    return [
      "div",
      { "data-artifact": href, "data-title": title },
      title === "" ? fileName(href) : title,
    ];
  },
  page_chip: (node) => {
    const href = stringAttr(node.attrs, "href");
    const title = stringAttr(node.attrs, "title");
    return [
      "a",
      { "data-page-chip": "", href, "data-title": title },
      pageTitle(href, title),
    ];
  },
  table: () => ["div", { class: "table-scroll" }, ["table", ["tbody", 0]]],
  table_row: () => ["tr", 0],
  table_header: cellDOM("th"),
  table_cell: cellDOM("td"),
  raw: () => ["pre", { class: "raw" }, ["code", 0]],
  image: (node) => [
    "img",
    {
      src: stringAttr(node.attrs, "src"),
      alt: stringAttr(node.attrs, "alt"),
      title: stringAttr(node.attrs, "title") || null,
    },
  ],
  hard_break: () => ["br"],
  inline_html: (node) => {
    const html = stringAttr(node.attrs, "html");
    return ["span", { class: "inline-html", "data-html": html }, html];
  },
};

export const markDOM: Record<string, MarkToDOM> = {
  link: (mark) => [
    "a",
    {
      href: stringAttr(mark.attrs, "href"),
      title: stringAttr(mark.attrs, "title") || null,
      rel: "noopener noreferrer nofollow",
    },
    0,
  ],
  strong: () => ["strong", 0],
  em: () => ["em", 0],
  strike: () => ["s", 0],
  code: () => ["code", 0],
};

export const clipboardSerializer = new DOMSerializer(nodeDOM, markDOM);
