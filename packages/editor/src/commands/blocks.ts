import { schema } from "@conotes/core";
import { setBlockType, wrapIn } from "prosemirror-commands";
import type { NodeType } from "prosemirror-model";
import { liftListItem, wrapInList } from "prosemirror-schema-list";
import { TextSelection } from "prosemirror-state";
import type { Command, EditorState } from "prosemirror-state";
import { checkedAttr, numberAttr } from "../schema/attrs";
import { insertToggle } from "../nodes/toggle/toggle";

export const blockKinds = [
  "paragraph",
  "heading1",
  "heading2",
  "heading3",
  "bulletList",
  "orderedList",
  "taskList",
  "quote",
  "callout",
  "codeBlock",
  "divider",
  "toggle",
  "table",
] as const;

export type BlockKind = (typeof blockKinds)[number];

const nodes = schema.nodes;

function listDepth(state: EditorState): number | null {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    if ($from.node(depth).type === nodes.list_item) return depth;
  }
  return null;
}

export function currentBlock(state: EditorState): BlockKind | null {
  const { $from } = state.selection;
  const parent = $from.parent;
  if (parent.type === nodes.heading) {
    const level = numberAttr(parent.attrs, "level", 1);
    if (level === 1) return "heading1";
    if (level === 2) return "heading2";
    return "heading3";
  }
  if (parent.type === nodes.code_block) return "codeBlock";
  for (let depth = $from.depth - 1; depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (node.type === nodes.list_item && checkedAttr(node.attrs) !== null) {
      return "taskList";
    }
    if (node.type === nodes.bullet_list) return "bulletList";
    if (node.type === nodes.ordered_list) return "orderedList";
    if (node.type === nodes.blockquote) return "quote";
    if (node.type === nodes.callout) return "callout";
    if (node.type === nodes.toggle) return "toggle";
    if (node.type === nodes.table) return "table";
  }
  return parent.type === nodes.paragraph ? "paragraph" : null;
}

function switchList(listType: NodeType, checked: boolean | null): Command {
  return (state, dispatch) => {
    const itemDepth = listDepth(state);
    if (itemDepth === null) {
      if (!wrapInList(listType)(state)) return false;
      if (dispatch === undefined) return true;
      let tr = state.tr;
      wrapInList(listType)(state, (wrapped) => {
        tr = wrapped;
      });
      const after = tr.selection.$from;
      for (let depth = after.depth; depth > 0; depth -= 1) {
        if (after.node(depth).type === nodes.list_item) {
          tr.setNodeAttribute(after.before(depth), "checked", checked);
          break;
        }
      }
      dispatch(tr.scrollIntoView());
      return true;
    }
    const { $from } = state.selection;
    const item = $from.node(itemDepth);
    const list = $from.node(itemDepth - 1);
    if (list.type === listType && checkedAttr(item.attrs) === checked) {
      return liftListItem(nodes.list_item)(state, dispatch);
    }
    if (dispatch === undefined) return true;
    const tr = state.tr;
    if (list.type !== listType)
      tr.setNodeMarkup($from.before(itemDepth - 1), listType);
    tr.setNodeAttribute($from.before(itemDepth), "checked", checked);
    dispatch(tr);
    return true;
  };
}

const insertDivider: Command = (state, dispatch) => {
  const { $from } = state.selection;
  if ($from.depth < 1 || !$from.parent.isTextblock) return false;
  if (dispatch === undefined) return true;
  const rule = nodes.horizontal_rule.create();
  const tr = state.tr;
  if ($from.parent.content.size === 0) {
    tr.replaceWith($from.before(), $from.after(), [
      rule,
      nodes.paragraph.create(),
    ]);
    tr.setSelection(
      TextSelection.create(tr.doc, $from.before() + rule.nodeSize + 1),
    );
  } else {
    tr.insert($from.after(), [rule, nodes.paragraph.create()]);
    tr.setSelection(
      TextSelection.create(tr.doc, $from.after() + rule.nodeSize + 1),
    );
  }
  dispatch(tr.scrollIntoView());
  return true;
};

function emptyTable(): ReturnType<NodeType["create"]> {
  const row = (cell: NodeType): ReturnType<NodeType["create"]> =>
    nodes.table_row.create(null, [cell.create(), cell.create(), cell.create()]);
  return nodes.table.create(null, [
    row(nodes.table_header),
    row(nodes.table_cell),
    row(nodes.table_cell),
  ]);
}

const insertTable: Command = (state, dispatch) => {
  const { $from } = state.selection;
  if ($from.depth < 1 || !$from.parent.isTextblock) return false;
  if (!$from.node(-1).type.contentMatch.matchType(nodes.table)) return false;
  if (dispatch === undefined) return true;
  const table = emptyTable();
  const tr = state.tr;
  const at = $from.parent.content.size === 0 ? $from.before() : $from.after();
  if ($from.parent.content.size === 0) tr.replaceWith(at, $from.after(), table);
  else tr.insert(at, table);
  tr.setSelection(TextSelection.create(tr.doc, at + 3));
  dispatch(tr.scrollIntoView());
  return true;
};

export const blockCommands: Record<BlockKind, Command> = {
  paragraph: setBlockType(nodes.paragraph),
  heading1: setBlockType(nodes.heading, { level: 1 }),
  heading2: setBlockType(nodes.heading, { level: 2 }),
  heading3: setBlockType(nodes.heading, { level: 3 }),
  bulletList: switchList(nodes.bullet_list, null),
  orderedList: switchList(nodes.ordered_list, null),
  taskList: switchList(nodes.bullet_list, false),
  quote: wrapIn(nodes.blockquote),
  callout: wrapIn(nodes.callout, { kind: "note" }),
  codeBlock: setBlockType(nodes.code_block),
  divider: insertDivider,
  toggle: insertToggle,
  table: insertTable,
};
