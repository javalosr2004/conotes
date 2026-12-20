import type { ServerRules, ServerUpdate } from "@conotes/protocol";
export type Dialog =
  | { kind: "plugins" }
  | { kind: "theme" }
  | { kind: "find" }
  | { kind: "history"; pageId: string }
  | { kind: "move"; path: string }
  | { kind: "trash" }
  | { kind: "file"; path: string }
  | { kind: "computers"; signIn?: { runtimeId: string; agent: string } }
  | { kind: "share"; pageId: string }
  | { kind: "invite" }
  | { kind: "newTeamspace" }
  | { kind: "serverRules"; rules: ServerRules }
  | { kind: "serverUpdate"; update: ServerUpdate };

export interface Notice {
  id: number;
  title: string;
  detail: string;
  action?: { label: string; run: () => void };
}

export interface WorkspaceUi {
  notices: readonly Notice[];
  externalLink: string | null;
  dialog: Dialog | null;
  renaming: string | null;
  expanded: ReadonlySet<string>;
  focusTitle: string | null;
  jump: { pageId: string; heading: string } | null;
}

export const initialUi: WorkspaceUi = {
  notices: [],
  externalLink: null,
  dialog: null,
  renaming: null,
  expanded: new Set(),
  focusTitle: null,
  jump: null,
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

const keptNotices = 3;

export function withNotice(
  ui: WorkspaceUi,
  notice: Omit<Notice, "id">,
): WorkspaceUi {
  const id = (ui.notices.at(-1)?.id ?? 0) + 1;
  const notices = [...ui.notices, { ...notice, id }];
  return { ...ui, notices: notices.slice(-keptNotices) };
}

export function withoutNotice(ui: WorkspaceUi, id: number): WorkspaceUi {
  return { ...ui, notices: ui.notices.filter((notice) => notice.id !== id) };
}
