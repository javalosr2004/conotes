import type { ServerMessage } from "@conotes/protocol";
import type { Tree } from "./scanTree";

export type TreeChange = Extract<
  ServerMessage,
  { type: "tree.changed" }
>["changes"][number];

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((name, index) => name === b[index]);
}

export function treeChanges(before: Tree, after: Tree): TreeChange[] {
  const changes: TreeChange[] = [];
  for (const item of before.items) {
    if (!after.byPath.has(item.entry.path)) {
      changes.push({ kind: "removed", path: item.entry.path });
    }
  }
  for (const item of after.items) {
    const old = before.byPath.get(item.entry.path);
    if (
      old === undefined ||
      JSON.stringify(old.entry) !== JSON.stringify(item.entry)
    ) {
      changes.push({ kind: "upserted", entry: item.entry });
    }
  }
  for (const [folder, names] of after.order) {
    const old = before.order.get(folder);
    if (old === undefined || !sameList(old, names)) {
      changes.push({ kind: "ordered", folder, names });
    }
  }
  return changes;
}
