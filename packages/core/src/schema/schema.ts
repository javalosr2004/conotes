import { Schema } from "prosemirror-model";
import type { ChartSpec } from "@conotes/protocol";

export const calloutKinds = [
  "note",
  "tip",
  "important",
  "warning",
  "caution",
] as const;

export type CalloutKind = (typeof calloutKinds)[number];

export const emptyChart: ChartSpec = {
  type: "bar",
  title: "",
  unit: "",
  data: [],
};

const cellAttrs = {
  colspan: { default: 1 },
  rowspan: { default: 1 },
  colwidth: { default: null },
  align: { default: null },
};

export const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { group: "block", content: "inline*" },
    heading: {
      group: "block",
      attrs: { level: { default: 1 } },
      content: "inline*",
      defining: true,
    },
    blockquote: { group: "block", content: "block+", defining: true },
    callout: {
      group: "block",
      attrs: { kind: { default: "note" } },
      content: "block+",
      defining: true,
    },
    bullet_list: { group: "block", content: "list_item+" },
    ordered_list: {
      group: "block",
      attrs: { order: { default: 1 } },
      content: "list_item+",
    },
    list_item: {
      attrs: { checked: { default: null } },
      content: "block+",
      defining: true,
    },
    code_block: {
      group: "block",
      attrs: { language: { default: "" } },
      content: "text*",
      marks: "",
      code: true,
      defining: true,
    },
    horizontal_rule: { group: "block" },
    toggle: {
      group: "block",
      content: "toggle_summary block*",
      defining: true,
    },
    toggle_summary: { content: "text*", marks: "" },
    chart: {
      group: "block",
      attrs: { spec: { default: emptyChart } },
      atom: true,
    },
    svg: { group: "block", content: "text*", marks: "", code: true },
    artifact: {
      group: "block",
      attrs: { href: {}, title: { default: "" }, inline: { default: false } },
      atom: true,
    },
    page_chip: {
      group: "block",
      attrs: { href: {}, title: { default: "" } },
      atom: true,
    },
    table: {
      group: "block",
      content: "table_row+",
      tableRole: "table",
      isolating: true,
      allowGapCursor: false,
    },
    table_row: {
      content: "(table_header | table_cell)+",
      tableRole: "row",
      allowGapCursor: false,
    },
    table_header: {
      attrs: cellAttrs,
      content: "inline*",
      tableRole: "header_cell",
      isolating: true,
    },
    table_cell: {
      attrs: cellAttrs,
      content: "inline*",
      tableRole: "cell",
      isolating: true,
    },
    raw: { group: "block", content: "text*", marks: "", code: true },
    text: { group: "inline" },
    image: {
      group: "inline",
      inline: true,
      marks: "link strong em strike",
      attrs: { src: {}, alt: { default: "" }, title: { default: null } },
    },
    hard_break: { group: "inline", inline: true, selectable: false, marks: "" },
    inline_html: {
      group: "inline",
      inline: true,
      atom: true,
      marks: "link strong em strike",
      attrs: { html: {} },
    },
  },
  marks: {
    link: {
      attrs: { href: {}, title: { default: null } },
      inclusive: false,
    },
    strong: {},
    em: {},
    strike: {},
    code: { excludes: "strong em strike code" },
  },
});
