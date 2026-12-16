import type { StepJson } from "@conotes/protocol";
import type { HistoryEntry } from "../connection/localMessages";
import type { IncomingMessage } from "../connection/messages";

export interface DocJson {
  type: "doc";
  [key: string]: unknown;
}

export interface PageState {
  doc: DocJson | null;
  snapshotCount: number;
  version: number;
  unconfirmed: readonly StepJson[];
  history: readonly HistoryEntry[] | null;
  preview: { versionId: string; doc: DocJson } | null;
}

export const emptyPage: PageState = {
  doc: null,
  snapshotCount: 0,
  version: 0,
  unconfirmed: [],
  history: null,
  preview: null,
};

const pageMessageTypes = new Set<IncomingMessage["type"]>([
  "page.snapshot",
  "page.steps",
  "history.added",
  "history.listed",
  "history.previewed",
]);

export function pageIdOf(message: IncomingMessage): string | null {
  if (!pageMessageTypes.has(message.type) || !("pageId" in message))
    return null;
  return message.pageId;
}

export function recordSent(
  state: PageState,
  steps: readonly StepJson[],
): PageState {
  return { ...state, unconfirmed: [...state.unconfirmed, ...steps] };
}

export function reducePage(
  state: PageState,
  message: IncomingMessage,
  clientId: string,
): PageState {
  if (message.type === "page.snapshot") {
    if (state.doc !== null && message.version === state.version) return state;
    return {
      ...state,
      doc: message.doc,
      version: message.version,
      snapshotCount: state.snapshotCount + 1,
    };
  }
  if (message.type === "page.steps") {
    const version = message.version + message.steps.length;
    if (message.clientId !== clientId) return { ...state, version };
    return {
      ...state,
      version,
      unconfirmed: state.unconfirmed.slice(message.steps.length),
    };
  }
  if (message.type === "history.listed") {
    return { ...state, history: message.entries };
  }
  if (message.type === "history.added") {
    const history = state.history;
    return {
      ...state,
      history: history === null ? null : [message.entry, ...history],
    };
  }
  if (message.type === "history.previewed") {
    return {
      ...state,
      preview: { versionId: message.versionId, doc: message.doc },
    };
  }
  return state;
}
