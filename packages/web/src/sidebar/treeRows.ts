import type { TreeEntry } from "@conotes/protocol";
import type { PageMove } from "../workspace/actions";
import {
  childFolderOf,
  isWithin,
  parentOf,
  sidebarChildren,
} from "../workspace/pageTree";
import type { TreeSource } from "../workspace/pageTree";

export interface TreeRow {
  entry: TreeEntry;
  level: number;
  position: number;
  siblings: number;
  hasChildren: boolean;
  expanded: boolean;
  parentPath: string | null;
}

export type DropPlacement = "before" | "after" | "inside";

function childrenOf(tree: TreeSource, entry: TreeEntry): readonly TreeEntry[] {
  const folder = childFolderOf(entry);
  return folder === null ? [] : sidebarChildren(tree, folder);
}

export function visibleRows(
  tree: TreeSource,
  expanded: ReadonlySet<string>,
): TreeRow[] {
  const rows: TreeRow[] = [];
  const walk = (
    entries: readonly TreeEntry[],
    level: number,
    parentPath: string | null,
  ): void => {
    entries.forEach((entry, index) => {
      const children = childrenOf(tree, entry);
      const open = children.length > 0 && expanded.has(entry.path);
      rows.push({
        entry,
        level,
        position: index + 1,
        siblings: entries.length,
        hasChildren: children.length > 0,
        expanded: open,
        parentPath,
      });
      if (open) walk(children, level + 1, entry.path);
    });
  };
  walk(sidebarChildren(tree, ""), 1, null);
  return rows;
}

export function placementAt(
  offsetY: number,
  height: number,
  canNest: boolean,
): DropPlacement {
  const ratio = height <= 0 ? 0.5 : offsetY / height;
  if (!canNest) return ratio < 0.5 ? "before" : "after";
  if (ratio < 0.25) return "before";
  if (ratio > 0.75) return "after";
  return "inside";
}

export function planMove(
  tree: TreeSource,
  draggedPath: string,
  targetPath: string,
  placement: DropPlacement,
): PageMove | null {
  const dragged = tree.entries.get(draggedPath);
  const target = tree.entries.get(targetPath);
  if (dragged === undefined || target === undefined) return null;
  if (isWithin(target.path, dragged)) return null;
  if (placement === "inside") {
    if (childFolderOf(target) === null) return null;
    const siblings = childrenOf(tree, target).filter(
      (entry) => entry.path !== draggedPath,
    );
    return {
      path: draggedPath,
      parentPath: target.path,
      index: siblings.length,
    };
  }
  const parent = parentOf(tree, target.path);
  const siblings = (
    parent === null ? sidebarChildren(tree, "") : childrenOf(tree, parent)
  ).filter((entry) => entry.path !== draggedPath);
  const at = siblings.findIndex((entry) => entry.path === target.path);
  return {
    path: draggedPath,
    parentPath: parent?.path ?? null,
    index: placement === "before" ? at : at + 1,
  };
}

export function siblingMove(
  tree: TreeSource,
  path: string,
  direction: -1 | 1,
): PageMove | null {
  const parent = parentOf(tree, path);
  const siblings =
    parent === null ? sidebarChildren(tree, "") : childrenOf(tree, parent);
  const at = siblings.findIndex((entry) => entry.path === path);
  const index = at + direction;
  if (at === -1 || index < 0 || index >= siblings.length) return null;
  return { path, parentPath: parent?.path ?? null, index };
}
