import { ownerAccess, roleOnPage } from "@conotes/core";
import type { Access } from "@conotes/core";
import type { Role, ServerMessage, TreeEntry } from "@conotes/protocol";
import { ancestorsOf, entryById, folderOf, nameOf } from "./pageTree";
import type { FolderOrder } from "./pageTree";

export type TrashItem = Extract<
  ServerMessage,
  { type: "trash.listed" }
>["items"][number];

export interface WorkspaceState {
  name: string;
  joined: boolean;
  entries: ReadonlyMap<string, TreeEntry>;
  order: FolderOrder;
  favorites: readonly string[];
  trash: readonly TrashItem[] | null;
  access: Access;
}

export const emptyWorkspace: WorkspaceState = {
  name: "",
  joined: false,
  entries: new Map(),
  order: {},
  favorites: [],
  trash: null,
  access: ownerAccess,
};

export function roleOn(state: WorkspaceState, pageId: string): Role | null {
  const entry = entryById(state, pageId);
  if (entry === undefined) return roleOnPage(state.access, [pageId]);
  return roleAtEntry(state, entry);
}

export function roleAtEntry(
  state: WorkspaceState,
  entry: TreeEntry,
): Role | null {
  const chain = [entry, ...ancestorsOf(state, entry.path).reverse()].map(
    (item) => item.id,
  );
  return roleOnPage(state.access, chain);
}

function orderOf(tree: readonly TreeEntry[]): FolderOrder {
  const order: Record<string, string[]> = {};
  for (const entry of tree) {
    const folder = folderOf(entry.path);
    (order[folder] ??= []).push(nameOf(entry.path));
  }
  return order;
}

function withChanges(
  state: WorkspaceState,
  changes: Extract<ServerMessage, { type: "tree.changed" }>["changes"],
): WorkspaceState {
  const entries = new Map(state.entries);
  const order = { ...state.order };
  for (const change of changes) {
    if (change.kind === "removed") entries.delete(change.path);
    else if (change.kind === "upserted") {
      entries.set(change.entry.path, change.entry);
    } else order[change.folder] = change.names;
  }
  return { ...state, entries, order };
}

export function reduceWorkspace(
  state: WorkspaceState,
  message: ServerMessage,
): WorkspaceState {
  if (message.type === "workspace.joined") {
    return {
      ...state,
      name: message.name,
      joined: true,
      entries: new Map(message.tree.map((entry) => [entry.path, entry])),
      order: orderOf(message.tree),
    };
  }
  if (message.type === "tree.changed") {
    return withChanges(state, message.changes);
  }
  if (message.type === "favorites.changed") {
    return { ...state, favorites: message.pageIds };
  }
  if (message.type === "trash.listed") {
    return { ...state, trash: message.items };
  }
  if (message.type === "myAccess.changed") {
    return { ...state, access: { role: message.role, pages: message.pages } };
  }
  return state;
}
