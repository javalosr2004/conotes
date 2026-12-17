import type { AgentChoice } from "@conotes/protocol";

export interface SidePanel {
  open: boolean;
  chatId: string | null;
  listing: boolean;
  draftAgent: AgentChoice | null;
  focus: number;
}

export const closedPanel: SidePanel = {
  open: false,
  chatId: null,
  listing: false,
  draftAgent: null,
  focus: 0,
};

export function toggled(panel: SidePanel): SidePanel {
  return panel.open
    ? { ...panel, open: false }
    : { ...panel, open: true, focus: panel.focus + 1 };
}

export function showChat(panel: SidePanel, chatId: string | null): SidePanel {
  return {
    ...panel,
    open: true,
    focus: panel.focus + 1,
    chatId,
    listing: false,
  };
}
