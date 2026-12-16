import { schema } from "@conotes/core";
import {
  InputRule,
  inputRules,
  textblockTypeInputRule,
  wrappingInputRule,
} from "prosemirror-inputrules";
import type { MarkType } from "prosemirror-model";
import { TextSelection } from "prosemirror-state";
import type { Plugin } from "prosemirror-state";
import { findWrapping } from "prosemirror-transform";
import { numberAttr } from "../schema/attrs";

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

const taskRule = new InputRule(
  /^\s*(?:[-+*]\s)?\[( |x|X)\]\s$/,
  (state, match, start, end) => {
    const checked = match[1] !== " ";
    const $start = state.doc.resolve(start);
    const itemDepth = $start.depth - 1;
    if (
      itemDepth > 0 &&
      $start.node(itemDepth).type === nodes.list_item &&
      $start.index(itemDepth) === 0
    ) {
      return state.tr
        .delete(start, end)
        .setNodeAttribute($start.before(itemDepth), "checked", checked);
    }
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
  },
);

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

export function markdownInputRules(): Plugin {
  return inputRules({
    rules: [
      textblockTypeInputRule(/^(#{1,6})\s$/, nodes.heading, (match) => ({
        level: match[1]?.length ?? 1,
      })),
      taskRule,
      wrappingInputRule(/^\s*[-+*]\s$/, nodes.bullet_list),
      wrappingInputRule(
        /^(\d+)\.\s$/,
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
