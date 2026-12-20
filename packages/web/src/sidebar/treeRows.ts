import { templatesFolder } from "@conotes/core";
import type { TreeEntry } from "@conotes/protocol";
import type { PageMove } from "../workspace/actions";
import {
  childFolderOf,
  isWithin,
  parentOf,
  sidebarChildren,
  sortedChildren,
  topRows,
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
  return folder === null || folder === templatesFolder
    ? []
    : sidebarChildren(tree, folder);
}

export function visibleRows(
  tree: TreeSource,
  expanded: ReadonlySet<string>,
  top: readonly TreeEntry[] = topRows(tree),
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
  walk(top, 1, null);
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

function folderSiblings(
  tree: TreeSource,
  parent: TreeEntry | null,
  without: string,
): readonly TreeEntry[] {
  const folder = parent === null ? "" : childFolderOf(parent);
  if (folder === null) return [];
  return sortedChildren(tree, folder).filter((entry) => entry.path !== without);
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
    return {
      path: draggedPath,
      parent: target.path,
      index: folderSiblings(tree, target, draggedPath).length,
    };
  }
  const parent = parentOf(tree, target.path);
  const at = folderSiblings(tree, parent, draggedPath).indexOf(target);
  return {
    path: draggedPath,
    parent: parent?.path ?? null,
    index: placement === "before" ? at : at + 1,
  };
}

export function siblingMove(
  tree: TreeSource,
  path: string,
  direction: -1 | 1,
): PageMove | null {
  const parent = parentOf(tree, path);
  const visible =
    parent === null
      ? topRows(tree)
      : sidebarChildren(tree, childFolderOf(parent) ?? "");
  const at = visible.findIndex((entry) => entry.path === path);
  const neighbor = at === -1 ? undefined : visible[at + direction];
  if (neighbor === undefined) return null;
  const index = folderSiblings(tree, parent, path).indexOf(neighbor);
  return {
    path,
    parent: parent?.path ?? null,
    index: direction === -1 ? index : index + 1,
  };
}
