import { closeHistory } from "prosemirror-history";
import { Slice } from "prosemirror-model";
import type { EditorView } from "prosemirror-view";

export type Replace = (text: string) => boolean;

function sharedLength(
  longest: number,
  same: (offset: number) => boolean,
): number {
  let length = 0;
  while (length < longest && same(length)) length += 1;
  return length;
}

function changeBetween(
  before: string,
  after: string,
): { from: number; to: number; text: string } {
  const left = Array.from(before);
  const right = Array.from(after);
  const shortest = Math.min(left.length, right.length);
  const start = sharedLength(shortest, (at) => left[at] === right[at]);
  const end = sharedLength(
    shortest - start,
    (at) => left.at(-1 - at) === right.at(-1 - at),
  );
  const from = left.slice(0, start).join("").length;
  return {
    from,
    to: from + left.slice(start, left.length - end).join("").length,
    text: right.slice(start, right.length - end).join(""),
  };
}

export function replaceText(
  view: EditorView,
  start: number,
  before: string,
  after: string,
): void {
  if (before === after) return;
  const change = changeBetween(before, after);
  const from = start + change.from;
  const to = start + change.to;
  const { doc, schema, tr } = view.state;
  const first = change.from === 0 ? doc.nodeAt(from) : null;
  const marks = first?.marks ?? doc.resolve(from).marks();
  if (change.text === "") tr.replace(from, to, Slice.empty);
  else tr.replaceWith(from, to, schema.text(change.text, marks));
  view.dispatch(closeHistory(tr));
  view.dispatch(closeHistory(view.state.tr));
}
