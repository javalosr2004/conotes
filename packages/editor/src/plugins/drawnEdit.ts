import type { Node } from "prosemirror-model";
import { rendererFor } from "../renderers/renderers";
import { stringAttr } from "../schema/attrs";

export interface DrawnEdit {
  from: number;
  to: number;
  language: string;
  before: string;
  replaced: string;
  after: string;
}

const fence = "```";

export function drawnEditAt(
  doc: Node,
  from: number,
  to: number,
): DrawnEdit | null {
  const $from = doc.resolve(from);
  const block = $from.parent;
  if (block.type.name !== "code_block" || to > $from.end()) return null;
  const language = stringAttr(block.attrs, "language");
  const source = block.textContent;
  if (rendererFor(language) === null || source.includes(fence)) return null;
  const start = $from.parentOffset;
  const end = start + to - from;
  return {
    from: $from.before(),
    to: $from.after(),
    language,
    before: source.slice(0, start),
    replaced: source.slice(start, end),
    after: source.slice(end),
  };
}

export function followingEdit(edit: DrawnEdit, source: string): DrawnEdit {
  const at = edit.replaced === "" ? -1 : source.indexOf(edit.replaced);
  if (at === -1) return edit;
  return {
    ...edit,
    before: source.slice(0, at),
    after: source.slice(at + edit.replaced.length),
  };
}

export function drawnSource(edit: DrawnEdit, text: string): string {
  return edit.before + text + edit.after;
}

export function drawnMarkdown(edit: DrawnEdit, text: string): string {
  const lines = text.slice(0, text.lastIndexOf("\n") + 1);
  const shown = edit.after.trim() === "" ? text : lines;
  const source = drawnSource(edit, shown === "" ? edit.replaced : shown);
  return `${fence}${edit.language}\n${source}\n${fence}`;
}
