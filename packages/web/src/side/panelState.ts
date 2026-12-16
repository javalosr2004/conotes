import type { AgentChoice, CommentAnchor } from "@conotes/protocol";

export type SideTab = "chat" | "comments";

export interface ThreadDraft {
  pageId: string;
  anchor: CommentAnchor;
}

export interface SidePanel {
  open: SideTab | null;
  last: SideTab;
  chatId: string | null;
  listing: boolean;
  draftAgent: AgentChoice | null;
  draftThread: ThreadDraft | null;
  activeThread: string | null;
  focus: number;
}

export const closedPanel: SidePanel = {
  open: null,
  last: "chat",
  chatId: null,
  listing: false,
  draftAgent: null,
  draftThread: null,
  activeThread: null,
  focus: 0,
};

export function showTab(panel: SidePanel, tab: SideTab): SidePanel {
  return { ...panel, open: tab, last: tab, focus: panel.focus + 1 };
}

export function toggled(panel: SidePanel, tab: SideTab | null): SidePanel {
  const wanted = tab ?? panel.last;
  return panel.open === wanted
    ? { ...panel, open: null }
    : showTab(panel, wanted);
}

export function showChat(panel: SidePanel, chatId: string | null): SidePanel {
  return { ...showTab(panel, "chat"), chatId, listing: false };
}

export function showThread(panel: SidePanel, threadId: string): SidePanel {
  return { ...showTab(panel, "comments"), activeThread: threadId };
}

export function startThread(panel: SidePanel, draft: ThreadDraft): SidePanel {
  return {
    ...showTab(panel, "comments"),
    draftThread: draft,
    activeThread: null,
  };
}
