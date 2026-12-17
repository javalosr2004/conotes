import type { AgentChoice } from "@conotes/protocol";

export interface SidePanel {
  open: boolean;
  tab: "chats" | "jobs";
  chatId: string | null;
  listing: boolean;
  draftAgent: AgentChoice | null;
  focus: number;
  jobForm: { jobId: string | null } | null;
}

export const closedPanel: SidePanel = {
  open: false,
  tab: "chats",
  chatId: null,
  listing: false,
  draftAgent: null,
  focus: 0,
  jobForm: null,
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
    tab: "chats",
    chatId,
    listing: false,
    jobForm: null,
  };
}

export function showJobForm(panel: SidePanel, jobId: string | null): SidePanel {
  return { ...panel, open: true, listing: false, jobForm: { jobId } };
}

export function showJobs(panel: SidePanel): SidePanel {
  return { ...panel, open: true, tab: "jobs", jobForm: null };
}
