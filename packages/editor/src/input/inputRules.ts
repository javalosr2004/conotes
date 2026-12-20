import { schema } from "@conotes/core";
import {
  InputRule,
  inputRules,
  textblockTypeInputRule,
  wrappingInputRule,
} from "prosemirror-inputrules";
import type { Attrs, MarkType, NodeType } from "prosemirror-model";
import { TextSelection } from "prosemirror-state";
import type { EditorState, Plugin, Transaction } from "prosemirror-state";
import { canJoin, findWrapping } from "prosemirror-transform";
import { numberAttr } from "../schema/attrs";

import { wikiRule } from "./wikiInput";

const nodes = schema.nodes;
const marks = schema.marks;

function markRule(
  pattern: RegExp,
  type: MarkType,
  delimiter: number,
): InputRule {
  return new InputRule(pattern, (state, match, start, end) => {
    const whole = match[0];
    const inner = match[1];
    if (inner === undefined) return null;
    const openStart = start + whole.length - inner.length - 2 * delimiter;
    const innerStart = openStart + delimiter;
    const innerEnd = innerStart + inner.length;
    const tr = state.tr.delete(innerEnd, end).delete(openStart, innerStart);
    tr.addMark(openStart, openStart + inner.length, type.create());
    return tr.removeStoredMark(type);
  });
}

interface ItemKind {
  list: NodeType;
  attrs: Attrs | null;
  checked: boolean | null;
}

function setItemKind(
  state: EditorState,
  start: number,
  end: number,
  kind: ItemKind,
): Transaction | null {
  const $start = state.doc.resolve(start);
  const itemDepth = $start.depth - 1;
  if (
    itemDepth < 1 ||
    $start.node(itemDepth).type !== nodes.list_item ||
    $start.index(itemDepth) !== 0
  ) {
    return null;
  }
  const list = $start.node(itemDepth - 1);
  const index = $start.index(itemDepth - 1);
  const itemPos = $start.before(itemDepth);
  const tr = state.tr.delete(start, end);
  if (kind.checked !== null) tr.setBlockType(start, start, nodes.paragraph);
  tr.setNodeAttribute(itemPos, "checked", kind.checked);
  if (list.type === kind.list) return tr;
  if (index < list.childCount - 1) {
    tr.split($start.after(itemDepth) - (end - start));
  }
  if (index > 0) tr.split(itemPos);
  const listPos = index > 0 ? itemPos + 1 : $start.before(itemDepth - 1);
  tr.setNodeMarkup(listPos, kind.list, kind.attrs);
  const listEnd = tr.doc.resolve(listPos + 1).after();
  for (const boundary of [listEnd, listPos]) {
    const $boundary = tr.doc.resolve(boundary);
    if (
      $boundary.nodeBefore?.type === $boundary.nodeAfter?.type &&
      canJoin(tr.doc, boundary)
    ) {
      tr.join(boundary);
    }
  }
  return tr;
}

const taskPattern = /^\s*(?:[-+*]\s)?\[( |x|X)\]\s$/;
const bulletPattern = /^\s*[-+*]\s$/;
const orderedPattern = /^(\d+)\.\s$/;

function itemKindRule(
  pattern: RegExp,
  kindOf: (match: RegExpMatchArray) => ItemKind,
): InputRule {
  return new InputRule(pattern, (state, match, start, end) =>
    setItemKind(state, start, end, kindOf(match)),
  );
}

const itemKindRules = [
  itemKindRule(taskPattern, (match) => ({
    list: nodes.bullet_list,
    attrs: null,
    checked: match[1] !== " ",
  })),
  itemKindRule(bulletPattern, () => ({
    list: nodes.bullet_list,
    attrs: null,
    checked: null,
  })),
  itemKindRule(orderedPattern, (match) => ({
    list: nodes.ordered_list,
    attrs: { order: Number(match[1]) },
    checked: null,
  })),
];

const taskRule = new InputRule(taskPattern, (state, match, start, end) => {
  const checked = match[1] !== " ";
  const tr = state.tr.delete(start, end);
  const $block = tr.doc.resolve(start);
  const range = $block.blockRange();
  const wrapping = range && findWrapping(range, nodes.bullet_list);
  if (range === null || wrapping === null) return null;
  tr.wrap(
    range,
    wrapping.map((wrapper) =>
      wrapper.type === nodes.list_item
        ? { type: wrapper.type, attrs: { checked } }
        : wrapper,
    ),
  );
  return tr;
});

const dividerRule = new InputRule(
  /^(?:--|\*\*|__)[-*_]$/,
  (state, match, start, end) => {
    const $start = state.doc.resolve(start);
    const text = match[0];
    if (new Set(text).size !== 1) return null;
    if ($start.parent.type !== nodes.paragraph || end !== $start.end()) {
      return null;
    }
    const blockStart = $start.before();
    const tr = state.tr.replaceWith(blockStart, $start.after(), [
      nodes.horizontal_rule.create(),
      nodes.paragraph.create(),
    ]);
    return tr.setSelection(TextSelection.create(tr.doc, blockStart + 2));
  },
);

const linkRule = new InputRule(
  /(!?)\[([^[\]]+)\]\(([^()\s]+)\)$/,
  (state, match, start, end) => {
    const [, bang, name = "", address = ""] = match;
    if (bang === "!") {
      const image = nodes.image.create({ src: address, alt: name });
      return state.tr.replaceWith(start, end, image);
    }
    const nameEnd = start + 1 + name.length;
    return state.tr
      .delete(nameEnd, end)
      .delete(start, start + 1)
      .addMark(start, nameEnd - 1, marks.link.create({ href: address }))
      .removeStoredMark(marks.link);
  },
);

export function markdownInputRules(): Plugin {
  return inputRules({
    rules: [
      textblockTypeInputRule(/^(#{1,6})\s$/, nodes.heading, (match) => ({
        level: match[1]?.length ?? 1,
      })),
      ...itemKindRules,
      taskRule,
      wrappingInputRule(bulletPattern, nodes.bullet_list),
      wrappingInputRule(
        orderedPattern,
        nodes.ordered_list,
        (match) => ({ order: Number(match[1]) }),
        (match, node) =>
          node.childCount + numberAttr(node.attrs, "order", 1) ===
          Number(match[1]),
      ),
      wrappingInputRule(/^\s*>\s$/, nodes.blockquote),
      textblockTypeInputRule(
        /^```([\w+#-]*)\s$/,
        nodes.code_block,
        (match) => ({
          language: match[1] ?? "",
        }),
      ),
      dividerRule,
      wikiRule,
      linkRule,
      markRule(
        /(?:^|[^*\w])\*\*([^*\s](?:[^*]*[^*\s])?)\*\*$/,
        marks.strong,
        2,
      ),
      markRule(/(?:^|[^_\w])__([^_\s](?:[^_]*[^_\s])?)__$/, marks.strong, 2),
      markRule(/(?:^|[^*\w])\*([^*\s](?:[^*]*[^*\s])?)\*$/, marks.em, 1),
      markRule(/(?:^|[^_\w])_([^_\s](?:[^_]*[^_\s])?)_$/, marks.em, 1),
      markRule(/(?:^|[^~])~~([^~\s](?:[^~]*[^~\s])?)~~$/, marks.strike, 2),
      markRule(/(?:^|[^`])`([^`]+)`$/, marks.code, 1),
    ],
  });
}
