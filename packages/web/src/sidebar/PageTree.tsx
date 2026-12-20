import { useCallback, useEffect, useState } from "react";
import type { DragEvent, KeyboardEvent, ReactElement } from "react";
import { isInstructionsPath } from "@conotes/core";
import type { TreeEntry } from "@conotes/protocol";
import { Menu } from "../menus/Menu";
import {
  createPage,
  movePage,
  openEntry,
  renamePage,
  setExpanded,
  setRenaming,
} from "../workspace/actions";
import { childFolderOf, templatesOf } from "../workspace/pageTree";
import {
  useTabs,
  useTree,
  useUi,
  useWorkspace,
} from "../workspace/WorkspaceContext";
import { newPageItems } from "./newPageItems";
import { offersTemplates, useRowMenuItems } from "./rowMenu";
import { placementAt, planMove, siblingMove, visibleRows } from "./treeRows";
import type { DropPlacement, TreeRow } from "./treeRows";
import { TreeRowView } from "./TreeRowView";

interface RowMenu {
  kind: "actions" | "new";
  entry: TreeEntry;
  anchor: Element | { getBoundingClientRect: () => DOMRect };
}

function pointAnchor(
  x: number,
  y: number,
): { getBoundingClientRect: () => DOMRect } {
  return { getBoundingClientRect: () => new DOMRect(x, y, 0, 0) };
}

export function PageTree({
  label,
  top,
  onNavigate,
}: {
  label: string;
  top?: readonly TreeEntry[];
  onNavigate: () => void;
}): ReactElement {
  const workspace = useWorkspace();
  const tree = useTree();
  const expanded = useUi((ui) => ui.expanded);
  const renaming = useUi((ui) => ui.renaming);
  const activeId = useTabs((tabs) => tabs.active);
  const rows = visibleRows(tree, expanded, top);
  const [focusedPath, setFocusedPath] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [drop, setDrop] = useState<{
    path: string;
    placement: DropPlacement;
  } | null>(null);
  const [menu, setMenu] = useState<RowMenu | null>(null);
  const closeMenu = useCallback(() => {
    setMenu(null);
  }, []);
  const actions = useRowMenuItems(menu?.entry ?? null, () => {
    if (menu !== null) setMenu({ ...menu, kind: "new" });
  });

  const currentRow = rows.find(
    (row) => row.entry.id !== null && row.entry.id === activeId,
  );
  const tabStop =
    rows.find((row) => row.entry.path === focusedPath)?.entry.path ??
    currentRow?.entry.path ??
    rows[0]?.entry.path;

  const [refocus, setRefocus] = useState<string | null>(null);
  useEffect(() => {
    if (refocus !== null) document.getElementById(`tree-${refocus}`)?.focus();
  }, [refocus, tree]);

  const focusRow = (row: TreeRow | undefined): void => {
    if (row === undefined) return;
    setFocusedPath(row.entry.path);
    document.getElementById(`tree-${row.entry.path}`)?.focus();
  };

  const open = (entry: TreeEntry): void => {
    openEntry(workspace, entry);
    onNavigate();
  };

  const onKeyDown =
    (row: TreeRow, index: number) =>
    (event: KeyboardEvent<HTMLLIElement>): void => {
      if (event.target !== event.currentTarget) return;
      const { entry } = row;
      const handled = (): void => {
        event.preventDefault();
        event.stopPropagation();
      };
      if (
        event.altKey &&
        (event.key === "ArrowUp" || event.key === "ArrowDown")
      ) {
        handled();
        const move = siblingMove(
          tree,
          entry.path,
          event.key === "ArrowUp" ? -1 : 1,
        );
        if (move === null) return;
        setRefocus(entry.path);
        movePage(workspace, move);
        return;
      }
      switch (event.key) {
        case "ArrowDown":
          handled();
          focusRow(rows[index + 1]);
          break;
        case "ArrowUp":
          handled();
          focusRow(rows[index - 1]);
          break;
        case "Home":
          handled();
          focusRow(rows[0]);
          break;
        case "End":
          handled();
          focusRow(rows[rows.length - 1]);
          break;
        case "ArrowRight":
          handled();
          if (row.hasChildren && !row.expanded)
            setExpanded(workspace, entry.path, true);
          else if (row.expanded) focusRow(rows[index + 1]);
          break;
        case "ArrowLeft":
          handled();
          if (row.expanded) setExpanded(workspace, entry.path, false);
          else
            focusRow(rows.find((other) => other.entry.path === row.parentPath));
          break;
        case "Enter":
        case " ":
          handled();
          open(entry);
          break;
        case "F2":
          handled();
          if (!isInstructionsPath(entry.path)) {
            setRenaming(workspace, entry.path);
          }
          break;
        case "ContextMenu":
          handled();
          setMenu({ kind: "actions", entry, anchor: event.currentTarget });
          break;
        case "F10":
          if (event.shiftKey) {
            handled();
            setMenu({ kind: "actions", entry, anchor: event.currentTarget });
          }
          break;
        default:
          break;
      }
    };

  const dropAt = (
    row: TreeRow,
    event: DragEvent<HTMLLIElement>,
  ): DropPlacement | null => {
    if (dragging === null) return null;
    const box = event.currentTarget.getBoundingClientRect();
    const placement = placementAt(
      event.clientY - box.top,
      box.height,
      childFolderOf(row.entry) !== null,
    );
    return planMove(tree, dragging, row.entry.path, placement) === null
      ? null
      : placement;
  };

  return (
    <>
      <ul role="tree" aria-label={label} className="tree">
        {rows.map((row, index) => (
          <TreeRowView
            key={row.entry.path}
            row={row}
            focused={row.entry.path === tabStop}
            current={row === currentRow}
            renaming={renaming === row.entry.path}
            drop={drop?.path === row.entry.path ? drop.placement : null}
            handlers={{
              onFocus: () => {
                setFocusedPath(row.entry.path);
                setRefocus(null);
              },
              onOpen: () => {
                open(row.entry);
              },
              onToggle: () => {
                setExpanded(workspace, row.entry.path, !row.expanded);
              },
              onKeyDown: onKeyDown(row, index),
              onMenu: (anchor) => {
                setMenu({
                  kind: "actions",
                  entry: row.entry,
                  anchor:
                    anchor instanceof Element
                      ? anchor
                      : pointAnchor(anchor.x, anchor.y),
                });
              },
              onAddChild: (anchor) => {
                if (offersTemplates(tree, row.entry)) {
                  setMenu({ kind: "new", entry: row.entry, anchor });
                  return;
                }
                createPage(workspace, row.entry);
                onNavigate();
              },
              onRename: (title) => {
                setRenaming(workspace, null);
                if (title !== null) renamePage(workspace, row.entry, title);
                document.getElementById(`tree-${row.entry.path}`)?.focus();
              },
              onDragStart: (event) => {
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("text/plain", row.entry.title);
                setDragging(row.entry.path);
              },
              onDragOver: (event) => {
                const placement = dropAt(row, event);
                if (placement === null) {
                  setDrop(null);
                  return;
                }
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                if (
                  drop?.path !== row.entry.path ||
                  drop.placement !== placement
                ) {
                  setDrop({ path: row.entry.path, placement });
                }
              },
              onDrop: (event) => {
                event.preventDefault();
                const placement = dropAt(row, event);
                const move =
                  dragging === null || placement === null
                    ? null
                    : planMove(tree, dragging, row.entry.path, placement);
                if (move !== null) movePage(workspace, move);
                setDragging(null);
                setDrop(null);
              },
              onDragEnd: () => {
                setDragging(null);
                setDrop(null);
              },
            }}
          />
        ))}
      </ul>
      {menu !== null && (
        <Menu
          key={menu.kind}
          label={
            menu.kind === "new"
              ? `New page in ${menu.entry.title}`
              : `${menu.entry.title} actions`
          }
          anchor={menu.anchor}
          items={
            menu.kind === "new"
              ? newPageItems(
                  workspace,
                  templatesOf(tree),
                  menu.entry,
                  onNavigate,
                )
              : actions
          }
          onClose={closeMenu}
        />
      )}
    </>
  );
}
