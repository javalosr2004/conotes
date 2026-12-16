import type { Command, EditorState, Transaction } from "prosemirror-state";
import { TextSelection } from "prosemirror-state";
import {
  CellSelection,
  addColumn,
  addColumnAfter,
  addColumnBefore,
  addRow,
  addRowAfter,
  addRowBefore,
  deleteColumn,
  deleteRow,
  deleteTable,
  goToNextCell,
  isInTable,
  moveTableColumn,
  moveTableRow,
  selectedRect,
  TableMap,
} from "prosemirror-tables";

export const tableCommandNames = [
  "addRowBefore",
  "addRowAfter",
  "addColumnBefore",
  "addColumnAfter",
  "moveRowUp",
  "moveRowDown",
  "moveColumnLeft",
  "moveColumnRight",
  "deleteRow",
  "deleteColumn",
  "deleteTable",
] as const;

export type TableCommand = (typeof tableCommandNames)[number];

type Rect = ReturnType<typeof selectedRect>;

function rectOf(state: EditorState): Rect | null {
  return isInTable(state) ? selectedRect(state) : null;
}

function bodyRowsOnly(command: Command): Command {
  return (state, dispatch, view) => {
    const rect = rectOf(state);
    if (rect === null || rect.top === 0) return false;
    return command(state, dispatch, view);
  };
}

function moveRow(by: -1 | 1): Command {
  return (state, dispatch) => {
    const rect = rectOf(state);
    if (rect === null || rect.top === 0) return false;
    const to = rect.top + by;
    if (to < 1 || to >= rect.map.height) return false;
    return moveTableRow({ from: rect.top, to, select: true })(state, dispatch);
  };
}

function moveColumn(by: -1 | 1): Command {
  return (state, dispatch) => {
    const rect = rectOf(state);
    if (rect === null) return false;
    const to = rect.left + by;
    if (to < 0 || to >= rect.map.width) return false;
    return moveTableColumn({ from: rect.left, to, select: true })(
      state,
      dispatch,
    );
  };
}

function withCaretIn(
  tr: Transaction,
  tableStart: number,
  row: number | "last",
  column: number | "last",
): Transaction | null {
  const table = tr.doc.nodeAt(tableStart - 1);
  if (table === null) return null;
  const map = TableMap.get(table);
  const at = map.positionAt(
    row === "last" ? map.height - 1 : row,
    column === "last" ? map.width - 1 : column,
    table,
  );
  tr.setSelection(TextSelection.near(tr.doc.resolve(tableStart + at + 1)));
  return tr.scrollIntoView();
}

function wholeTable(state: EditorState, tablePos: number): Rect | null {
  const table = state.doc.nodeAt(tablePos);
  if (table?.type.spec.tableRole !== "table") return null;
  const map = TableMap.get(table);
  return {
    map,
    table,
    tableStart: tablePos + 1,
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
  };
}

function thenCaretIn(
  command: Command,
  place: (rect: Rect) => { row: number; column: number },
): Command {
  return (state, dispatch, view) => {
    const rect = rectOf(state);
    if (rect === null) return false;
    if (dispatch === undefined) return command(state, undefined, view);
    const { row, column } = place(rect);
    return command(
      state,
      (tr) => {
        dispatch(withCaretIn(tr, rect.tableStart, row, column) ?? tr);
      },
      view,
    );
  };
}

export function addRowAtEnd(
  state: EditorState,
  tablePos: number,
): Transaction | null {
  const rect = wholeTable(state, tablePos);
  if (rect === null) return null;
  const tr = addRow(state.tr, rect, rect.map.height);
  return withCaretIn(tr, rect.tableStart, "last", 0);
}

export function addColumnAtEnd(
  state: EditorState,
  tablePos: number,
): Transaction | null {
  const rect = wholeTable(state, tablePos);
  if (rect === null) return null;
  const tr = addColumn(state.tr, rect, rect.map.width);
  return withCaretIn(tr, rect.tableStart, 0, "last");
}

export const tabInTable: Command = (state, dispatch) => {
  if (goToNextCell(1)(state, dispatch)) return true;
  if (!isInTable(state) || state.selection instanceof CellSelection) {
    return false;
  }
  const tr = addRowAtEnd(state, selectedRect(state).tableStart - 1);
  if (tr === null) return false;
  dispatch?.(tr);
  return true;
};

export const tableCommands: Record<TableCommand, Command> = {
  addRowBefore: bodyRowsOnly(
    thenCaretIn(addRowBefore, (rect) => ({ row: rect.top, column: rect.left })),
  ),
  addRowAfter: thenCaretIn(addRowAfter, (rect) => ({
    row: rect.bottom,
    column: rect.left,
  })),
  addColumnBefore: thenCaretIn(addColumnBefore, (rect) => ({
    row: rect.top,
    column: rect.left,
  })),
  addColumnAfter: thenCaretIn(addColumnAfter, (rect) => ({
    row: rect.top,
    column: rect.right,
  })),
  moveRowUp: moveRow(-1),
  moveRowDown: moveRow(1),
  moveColumnLeft: moveColumn(-1),
  moveColumnRight: moveColumn(1),
  deleteRow: bodyRowsOnly(deleteRow),
  deleteColumn,
  deleteTable,
};

export function tableAbilities(state: EditorState): TableCommand[] | null {
  if (!isInTable(state)) return null;
  return tableCommandNames.filter((name) => tableCommands[name](state));
}
