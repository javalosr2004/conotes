import { AllSelection, TextSelection } from "prosemirror-state";
import type { Command, EditorState, Selection } from "prosemirror-state";
import { BlockSelection } from "../plugins/blockSelection";

function isWholeBlockStep(name: string, tableRole: unknown): boolean {
  return name === "code_block" || tableRole === "table";
}

function widerSelections(state: EditorState): Selection[] {
  const { doc, selection } = state;
  if (selection instanceof AllSelection) return [];
  const { $from, $to } = selection;
  const wider: Selection[] = [];
  for (let depth = $from.sharedDepth($to.pos); depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (node.isTextblock) {
      wider.push(
        TextSelection.create(doc, $from.start(depth), $from.end(depth)),
      );
    }
    if (isWholeBlockStep(node.type.name, node.type.spec.tableRole)) {
      wider.push(
        new BlockSelection(
          doc.resolve($from.before(depth)),
          doc.resolve($from.after(depth)),
        ),
      );
    }
  }
  wider.push(new AllSelection(doc));
  return wider;
}

export const selectWider: Command = (state, dispatch) => {
  const { from, to } = state.selection;
  const next = widerSelections(state).find(
    (candidate) =>
      candidate.from <= from &&
      candidate.to >= to &&
      (candidate.from < from || candidate.to > to),
  );
  if (next !== undefined) dispatch?.(state.tr.setSelection(next));
  return true;
};
