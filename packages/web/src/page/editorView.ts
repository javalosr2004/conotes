import type {
  EditorSelection,
  OutlineHeading,
  SlashKey,
} from "./editorBoundary";
import { isMenuKey, stepIndex } from "../menus/menuNavigation";

export interface EditorView {
  outline: readonly OutlineHeading[];
  selection: EditorSelection | null;
  slash: { query: string; active: number } | null;
}

export const emptyEditorView: EditorView = {
  outline: [],
  selection: null,
  slash: null,
};

function sameSelection(
  a: EditorSelection | null,
  b: EditorSelection | null,
): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.empty === b.empty &&
    a.focused === b.focused &&
    a.block === b.block &&
    a.marks.join() === b.marks.join()
  );
}

export function withSelection(
  view: EditorView,
  selection: EditorSelection | null,
): EditorView {
  return sameSelection(view.selection, selection)
    ? view
    : { ...view, selection };
}

export function withSlash(view: EditorView, query: string | null): EditorView {
  if (query === null)
    return view.slash === null ? view : { ...view, slash: null };
  if (view.slash?.query === query) return view;
  return { ...view, slash: { query, active: 0 } };
}

export type SlashOutcome =
  | { kind: "move"; view: EditorView }
  | { kind: "choose"; index: number }
  | { kind: "close" }
  | { kind: "ignore" };

export function slashKeyOutcome(
  view: EditorView,
  key: SlashKey,
  itemCount: number,
): SlashOutcome {
  const slash = view.slash;
  if (slash === null) return { kind: "ignore" };
  if (key === "Escape") return { kind: "close" };
  if (itemCount === 0) return { kind: "ignore" };
  if (key === "Enter" || key === "Tab")
    return { kind: "choose", index: slash.active };
  if (!isMenuKey(key)) return { kind: "ignore" };
  const active = stepIndex(
    new Array<boolean>(itemCount).fill(false),
    slash.active,
    key,
  );
  return { kind: "move", view: { ...view, slash: { ...slash, active } } };
}
