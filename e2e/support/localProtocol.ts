import { protocolVersion } from "@conotes/protocol";
import type { OrderFile, TreeEntry } from "@conotes/protocol";
import type { Doc } from "./fakeWorkspace";

export interface HistoryEntry {
  id: string;
  at: string;
  by: string;
  kind: "snapshot" | "turn";
}

export interface TrashItem {
  trashId: string;
  path: string;
  title: string;
  kind: TreeEntry["kind"];
  trashedAt: string;
}

export interface FindResult {
  path: string;
  pageId: string | null;
  title: string;
  excerpt: string;
  matches: [number, number][];
}

export type LocalClientMessage =
  | {
      type: "page.create";
      id: string;
      parentPath: string | null;
      title: string;
    }
  | { type: "page.identify"; path: string }
  | { type: "page.rename"; path: string; title: string }
  | {
      type: "page.move";
      path: string;
      parentPath: string | null;
      index: number;
    }
  | { type: "page.trash"; path: string }
  | { type: "trash.list" }
  | { type: "trash.restore"; trashId: string }
  | { type: "favorite.set"; path: string; favorite: boolean }
  | { type: "find.query"; requestId: string; text: string }
  | { type: "history.list"; pageId: string }
  | { type: "history.preview"; pageId: string; versionId: string }
  | { type: "history.restore"; pageId: string; versionId: string };

export type LocalServerMessage =
  | { type: "workspaces.listed"; workspaces: { id: string; name: string }[] }
  | { type: "order.changed"; order: OrderFile }
  | { type: "favorites.changed"; pageIds: string[] }
  | { type: "trash.listed"; items: TrashItem[] }
  | { type: "find.results"; requestId: string; results: FindResult[] }
  | { type: "history.listed"; pageId: string; entries: HistoryEntry[] }
  | { type: "history.previewed"; pageId: string; versionId: string; doc: Doc };

const localTypes: ReadonlySet<string> = new Set<LocalClientMessage["type"]>([
  "page.create",
  "page.identify",
  "page.rename",
  "page.move",
  "page.trash",
  "trash.list",
  "trash.restore",
  "favorite.set",
  "find.query",
  "history.list",
  "history.preview",
  "history.restore",
]);

export function isLocalClientMessage(
  value: unknown,
): value is LocalClientMessage {
  return (
    typeof value === "object" &&
    value !== null &&
    "v" in value &&
    value.v === protocolVersion &&
    "type" in value &&
    typeof value.type === "string" &&
    localTypes.has(value.type)
  );
}
