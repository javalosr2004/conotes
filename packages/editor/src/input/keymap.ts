import { schema } from "@conotes/core";
import { baseKeymap, chainCommands, newlineInCode } from "prosemirror-commands";
import { redo, undo } from "prosemirror-history";
import { undoInputRule } from "prosemirror-inputrules";
import { keymap } from "prosemirror-keymap";
import {
  liftListItem,
  sinkListItem,
  splitListItem,
} from "prosemirror-schema-list";
import type { Command, Plugin } from "prosemirror-state";
import { goToNextCell } from "prosemirror-tables";
import { markCommands } from "../commands/marks";
import { tabInTable } from "../commands/tables";
import {
  focusCodeLanguage,
  indentCode,
  languageShortcut,
  outdentCode,
} from "../nodes/codeBlock/codeKeys";
import { backspaceInSummary, enterInSummary } from "../nodes/toggle/toggle";
import {
  extendBlocks,
  leaveEditor,
  selectBlock,
} from "../plugins/blockSelection";
import { checkedAttr } from "../schema/attrs";

const item = schema.nodes.list_item;

const splitTaskAware: Command = (state, dispatch, view) => {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (node.type === item) {
      const checked = checkedAttr(node.attrs) === null ? null : false;
      return splitListItem(item, { checked })(state, dispatch, view);
    }
  }
  return false;
};

const insertHardBreak: Command = chainCommands(
  newlineInCode,
  (state, dispatch) => {
    const { $from } = state.selection;
    const breakType = schema.nodes.hard_break;
    if (!$from.parent.canReplaceWith($from.index(), $from.index(), breakType)) {
      return false;
    }
    if (dispatch === undefined) return true;
    dispatch(
      state.tr.replaceSelectionWith(breakType.create()).scrollIntoView(),
    );
    return true;
  },
);

const insideListOrTable: Command = (state) => {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const role: unknown = $from.node(depth).type.spec.tableRole;
    if ($from.node(depth).type === item || role === "table") return true;
  }
  return false;
};

function toLineEdge(
  direction: "backward" | "forward",
  alter: "move" | "extend",
): Command {
  return (_state, _dispatch, view) => {
    const selection = view?.dom.ownerDocument.getSelection();
    if (typeof selection?.modify !== "function") return false;
    selection.modify(alter, direction, "lineboundary");
    return true;
  };
}

export const indent: Command = chainCommands(
  tabInTable,
  sinkListItem(item),
  insideListOrTable,
);

export const outdent: Command = chainCommands(
  goToNextCell(-1),
  liftListItem(item),
  insideListOrTable,
);

export function editorKeymaps(): Plugin[] {
  return [
    keymap({
      "Mod-z": undo,
      "Shift-Mod-z": redo,
      "Mod-y": redo,
      "Mod-b": markCommands.bold,
      "Mod-i": markCommands.italic,
      "Mod-Shift-s": markCommands.strike,
      "Mod-e": markCommands.code,
      Tab: chainCommands(indentCode, indent),
      "Shift-Tab": chainCommands(outdentCode, outdent),
      Escape: chainCommands(selectBlock, leaveEditor),
      "Shift-ArrowUp": extendBlocks(-1),
      "Shift-ArrowDown": extendBlocks(1),
      [languageShortcut]: focusCodeLanguage,
      "Mod-]": sinkListItem(item),
      "Mod-[": liftListItem(item),
      Enter: chainCommands(enterInSummary, splitTaskAware),
      "Shift-Enter": insertHardBreak,
      Backspace: chainCommands(undoInputRule, backspaceInSummary),
      Home: toLineEdge("backward", "move"),
      End: toLineEdge("forward", "move"),
      "Shift-Home": toLineEdge("backward", "extend"),
      "Shift-End": toLineEdge("forward", "extend"),
    }),
    keymap(baseKeymap),
  ];
}
