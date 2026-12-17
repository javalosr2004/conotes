import type { Person, ServerMessage } from "@conotes/protocol";
import { useStore } from "../state/store";
import { useWorkspace } from "../workspace/WorkspaceContext";

export type InboxEntry = Extract<
  ServerMessage,
  { type: "inbox.changed" }
>["items"][number];

export interface InboxState {
  entries: readonly InboxEntry[];
  chats: ReadonlySet<string>;
  pages: ReadonlySet<string>;
  people: readonly Person[];
}

export const emptyInbox: InboxState = {
  entries: [],
  chats: new Set(),
  pages: new Set(),
  people: [],
};

export function reduceInbox(
  state: InboxState,
  message: ServerMessage,
): InboxState {
  if (message.type === "inbox.changed") {
    return {
      ...state,
      entries: message.items,
      chats: new Set(message.chats),
      pages: new Set(message.pages),
    };
  }
  if (message.type === "people.listed") {
    return { ...state, people: message.people };
  }
  return state;
}

export function waitingCount(state: InboxState): number {
  return state.entries.filter((entry) => entry.unread).length;
}

export function useInbox<Selected>(
  select: (state: InboxState) => Selected,
): Selected {
  return useStore(useWorkspace().inbox, select);
}
