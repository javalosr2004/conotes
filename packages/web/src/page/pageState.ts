import type { EditorHandle, EditorSnapshot } from "@conotes/editor";
import type { HistoryEntry, ServerMessage } from "@conotes/protocol";
import { noComments, reduceComments } from "../comments/commentsState";
import type { CommentsState } from "../comments/commentsState";

export type DocJson = Extract<ServerMessage, { type: "page.snapshot" }>["doc"];
export type LinkedFrom = Extract<
  ServerMessage,
  { type: "page.links" }
>["links"];

export interface PageState {
  editor: EditorHandle | null;
  snapshot: EditorSnapshot | null;
  proseFocused: boolean;
  conflicts: number;
  history: readonly HistoryEntry[] | null;
  preview: { entryId: string; doc: DocJson } | null;
  comments: CommentsState;
  linkedFrom: LinkedFrom;
}

export const emptyPage: PageState = {
  editor: null,
  snapshot: null,
  proseFocused: false,
  conflicts: 0,
  history: null,
  preview: null,
  comments: noComments,
  linkedFrom: [],
};

function newestFirst(entries: readonly HistoryEntry[]): HistoryEntry[] {
  return entries.toSorted((a, b) => b.at.localeCompare(a.at));
}

export function reducePage(
  state: PageState,
  message: ServerMessage,
): PageState {
  const comments = reduceComments(state.comments, message);
  if (comments !== state.comments) return { ...state, comments };
  if (message.type === "page.links") {
    return { ...state, linkedFrom: message.links };
  }
  if (message.type === "page.conflicts") {
    return { ...state, conflicts: message.conflicts.length };
  }
  if (message.type === "history.listed") {
    return { ...state, history: newestFirst(message.entries) };
  }
  if (message.type === "history.added") {
    return state.history === null
      ? state
      : { ...state, history: newestFirst([message.entry, ...state.history]) };
  }
  if (message.type === "history.version") {
    return {
      ...state,
      preview: { entryId: message.entryId, doc: message.doc },
    };
  }
  return state;
}

export function pageIdOf(message: ServerMessage): string | null {
  return "pageId" in message ? (message.pageId ?? null) : null;
}
