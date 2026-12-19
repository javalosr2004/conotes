import { redo, redoDepth, undo, undoDepth } from "prosemirror-history";
import { TextSelection } from "prosemirror-state";
import type { Command, EditorState } from "prosemirror-state";
import { CellSelection } from "prosemirror-tables";
import { blockIds } from "../plugins/blockIds";
import {
  mentionTrigger,
  slashTrigger,
  wikiTrigger,
} from "../plugins/textTriggers";
import { numberAttr } from "../schema/attrs";
import { blockCommands, currentBlock } from "./blocks";
import type { BlockKind } from "./blocks";
import { activeMarks, currentLink, markCommands } from "./marks";
import type { MarkKind } from "./marks";
import { tableAbilities, tableCommands } from "./tables";
import type { TableCommand } from "./tables";

export type { TableCommand };

export type EditorCommand =
  BlockKind | MarkKind | TableCommand | "undo" | "redo";

const otherCommands: Record<TableCommand | "undo" | "redo", Command> = {
  ...tableCommands,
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
  wholeBlocks: boolean;
  block: BlockKind | null;
  marks: MarkKind[];
  link: string | null;
  slash: { query: string } | null;
  wiki: { query: string } | null;
  mention: { query: string } | null;
  canUndo: boolean;
  canRedo: boolean;
  table: TableCommand[] | null;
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
  const mention = mentionTrigger(state);
  return {
    selection: { anchor, head },
    empty,
    wholeBlocks: !(
      state.selection instanceof TextSelection ||
      state.selection instanceof CellSelection
    ),
    block: currentBlock(state),
    marks: activeMarks(state),
    link: currentLink(state),
    slash: slash === null ? null : { query: slash.query },
    wiki: wikiTrigger(state),
    mention: mention === null ? null : { query: mention.query },
    canUndo: undoDepth(state) > 0,
    canRedo: redoDepth(state) > 0,
    table: tableAbilities(state),
    headings,
  };
}
