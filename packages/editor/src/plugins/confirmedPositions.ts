import type { Node } from "prosemirror-model";
import { sendableSteps } from "prosemirror-collab";
import type { EditorState } from "prosemirror-state";

export function clampPos(pos: number, doc: Node): number {
  return Math.max(0, Math.min(pos, doc.content.size));
}

export function fromConfirmed(
  state: EditorState,
  pos: number,
  assoc: -1 | 1,
): number {
  let mapped = pos;
  for (const step of sendableSteps(state)?.steps ?? []) {
    mapped = step.getMap().map(mapped, assoc);
  }
  return clampPos(mapped, state.doc);
}
