import { schema } from "@conotes/core";
import { toggleMark } from "prosemirror-commands";
import type { MarkType } from "prosemirror-model";
import type { Command, EditorState } from "prosemirror-state";
import { stringAttr } from "../schema/attrs";

export const markKinds = ["bold", "italic", "strike", "code"] as const;

export type MarkKind = (typeof markKinds)[number];

const markTypes: Record<MarkKind, MarkType> = {
  bold: schema.marks.strong,
  italic: schema.marks.em,
  strike: schema.marks.strike,
  code: schema.marks.code,
};

export const markCommands: Record<MarkKind, Command> = {
  bold: toggleMark(markTypes.bold),
  italic: toggleMark(markTypes.italic),
  strike: toggleMark(markTypes.strike),
  code: toggleMark(markTypes.code),
};

function markActive(state: EditorState, type: MarkType): boolean {
  const { from, to, empty, $from } = state.selection;
  if (empty)
    return type.isInSet(state.storedMarks ?? $from.marks()) !== undefined;
  return state.doc.rangeHasMark(from, to, type);
}

export function activeMarks(state: EditorState): MarkKind[] {
  return markKinds.filter((kind) => markActive(state, markTypes[kind]));
}

export function currentLink(state: EditorState): string | null {
  const { $from, from, to, empty } = state.selection;
  let link = empty ? schema.marks.link.isInSet($from.marks()) : undefined;
  if (!empty) {
    state.doc.nodesBetween(from, to, (node) => {
      link ??= schema.marks.link.isInSet(node.marks);
      return link === undefined;
    });
  }
  return link === undefined ? null : stringAttr(link.attrs, "href");
}

function linkRangeAtCursor(
  state: EditorState,
): { from: number; to: number } | null {
  const { $from } = state.selection;
  const link = schema.marks.link.isInSet($from.marks());
  if (link === undefined) return null;
  const start = $from.start();
  const runs: { from: number; to: number }[] = [];
  $from.parent.forEach((child, offset) => {
    if (!link.isInSet(child.marks)) return;
    const last = runs.at(-1);
    const from = start + offset;
    if (last?.to === from) last.to = from + child.nodeSize;
    else runs.push({ from, to: from + child.nodeSize });
  });
  return (
    runs.find((run) => run.from <= $from.pos && $from.pos <= run.to) ?? null
  );
}

export function setLink(href: string | null): Command {
  return (state, dispatch) => {
    const range = state.selection.empty
      ? linkRangeAtCursor(state)
      : { from: state.selection.from, to: state.selection.to };
    if (range === null) return false;
    if (dispatch === undefined) return true;
    const type = schema.marks.link;
    const tr = state.tr.removeMark(range.from, range.to, type);
    if (href !== null) tr.addMark(range.from, range.to, type.create({ href }));
    dispatch(tr.scrollIntoView());
    return true;
  };
}
