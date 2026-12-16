import { redo, redoDepth, undo, undoDepth } from "prosemirror-history";
import type { Command, EditorState } from "prosemirror-state";
import {
  addColumnAfter,
  addRowAfter,
  deleteColumn,
  deleteRow,
  deleteTable,
} from "prosemirror-tables";
import { blockIds } from "../plugins/blockIds";
import { slashTrigger } from "../plugins/slashTrigger";
import { numberAttr } from "../schema/attrs";
import { blockCommands, currentBlock } from "./blocks";
import type { BlockKind } from "./blocks";
import { activeMarks, currentLink, markCommands } from "./marks";
import type { MarkKind } from "./marks";

export type TableCommand =
  | "addRowAfter"
  | "addColumnAfter"
  | "deleteRow"
  | "deleteColumn"
  | "deleteTable";

export type EditorCommand =
  BlockKind | MarkKind | TableCommand | "undo" | "redo";

const otherCommands: Record<TableCommand | "undo" | "redo", Command> = {
  addRowAfter,
  addColumnAfter,
  deleteRow,
  deleteColumn,
  deleteTable,
  undo,
  redo,
};

export const editorCommands: Record<EditorCommand, Command> = {
  ...blockCommands,
  ...markCommands,
  ...otherCommands,
};

export interface Heading {
  id: string;
  level: number;
  text: string;
}

export interface EditorSnapshot {
  selection: { anchor: number; head: number };
  empty: boolean;
  block: BlockKind | null;
  marks: MarkKind[];
  link: string | null;
  slash: { query: string } | null;
  canUndo: boolean;
  canRedo: boolean;
  headings: Heading[];
}

export function headingsOf(state: EditorState): Heading[] {
  const ids = blockIds(state);
  const headings: Heading[] = [];
  state.doc.forEach((child, _offset, index) => {
    if (child.type.name !== "heading") return;
    headings.push({
      id: ids[index] ?? "",
      level: numberAttr(child.attrs, "level", 1),
      text: child.textContent,
    });
  });
  return headings;
}

export function snapshotOf(
  state: EditorState,
  headings: Heading[],
): EditorSnapshot {
  const { anchor, head, empty } = state.selection;
  const slash = slashTrigger(state);
  return {
    selection: { anchor, head },
    empty,
    block: currentBlock(state),
    marks: activeMarks(state),
    link: currentLink(state),
    slash: slash === null ? null : { query: slash.query },
    canUndo: undoDepth(state) > 0,
    canRedo: redoDepth(state) > 0,
    headings,
  };
}
