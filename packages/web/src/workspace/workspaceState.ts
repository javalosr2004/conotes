import type { OrderFile, TreeEntry } from "@conotes/protocol";
import type { TrashItem } from "../connection/localMessages";
import type { IncomingMessage } from "../connection/messages";

export interface WorkspaceState {
  name: string;
  joined: boolean;
  entries: ReadonlyMap<string, TreeEntry>;
  order: OrderFile;
  favorites: readonly string[];
  trash: readonly TrashItem[] | null;
}

export const emptyWorkspace: WorkspaceState = {
  name: "",
  joined: false,
  entries: new Map(),
  order: {},
  favorites: [],
  trash: null,
};

function entriesByPath(entries: readonly TreeEntry[]): Map<string, TreeEntry> {
  return new Map(entries.map((entry) => [entry.path, entry]));
}

export function reduceWorkspace(
  state: WorkspaceState,
  message: IncomingMessage,
): WorkspaceState {
  if (message.type === "workspace.joined") {
    return {
      ...state,
      name: message.name,
      joined: true,
      entries: entriesByPath(message.tree),
    };
  }
  if (message.type === "tree.changed") {
    const entries = new Map(state.entries);
    for (const change of message.changes) {
      if (change.kind === "removed") entries.delete(change.path);
      else entries.set(change.entry.path, change.entry);
    }
    return { ...state, entries };
  }
  if (message.type === "order.changed") {
    return { ...state, order: { ...state.order, ...message.order } };
  }
  if (message.type === "favorites.changed") {
    return { ...state, favorites: message.pageIds };
  }
  if (message.type === "trash.listed") {
    return { ...state, trash: message.items };
  }
  return state;
}
