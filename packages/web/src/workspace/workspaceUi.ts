export type Dialog =
  | { kind: "find" }
  | { kind: "history"; pageId: string }
  | { kind: "move"; path: string }
  | { kind: "trash" }
  | { kind: "file"; path: string };

export interface WorkspaceUi {
  dialog: Dialog | null;
  renaming: string | null;
  expanded: ReadonlySet<string>;
  focusTitle: string | null;
  pendingOpen: string | null;
}

export const initialUi: WorkspaceUi = {
  dialog: null,
  renaming: null,
  expanded: new Set(),
  focusTitle: null,
  pendingOpen: null,
};

export function toggleExpanded(
  ui: WorkspaceUi,
  path: string,
  expanded: boolean,
): WorkspaceUi {
  if (ui.expanded.has(path) === expanded) return ui;
  const next = new Set(ui.expanded);
  if (expanded) next.add(path);
  else next.delete(path);
  return { ...ui, expanded: next };
}
