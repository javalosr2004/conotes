import type { TreeEntry } from "@conotes/protocol";
import { closeTab, openTab } from "../tabs/tabsState";
import { parentOf } from "./pageTree";
import type { Workspace } from "./workspace";
import { toggleExpanded } from "./workspaceUi";
import type { Dialog } from "./workspaceUi";

export interface PageMove {
  path: string;
  parentPath: string | null;
  index: number;
}

export function openDialog(workspace: Workspace, dialog: Dialog | null): void {
  workspace.ui.update((ui) => ({ ...ui, dialog }));
}

export function setExpanded(
  workspace: Workspace,
  path: string,
  expanded: boolean,
): void {
  workspace.ui.update((ui) => toggleExpanded(ui, path, expanded));
}

export function revealEntry(workspace: Workspace, entry: TreeEntry): void {
  let parent = parentOf(workspace.state.get(), entry.path);
  while (parent !== null) {
    setExpanded(workspace, parent.path, true);
    parent = parentOf(workspace.state.get(), parent.path);
  }
}

export function openPageById(workspace: Workspace, pageId: string): void {
  workspace.tabs.update((tabs) => openTab(tabs, pageId));
}

export function openEntry(workspace: Workspace, entry: TreeEntry): void {
  if (entry.kind !== "page") {
    openDialog(workspace, { kind: "file", path: entry.path });
  } else if (entry.id === null) {
    workspace.ui.update((ui) => ({ ...ui, pendingOpen: entry.path }));
    workspace.client.send({ type: "page.identify", path: entry.path });
  } else {
    openPageById(workspace, entry.id);
  }
}

export function closePage(workspace: Workspace, pageId: string): void {
  workspace.tabs.update((tabs) => closeTab(tabs, pageId));
}

export function createPage(
  workspace: Workspace,
  parent: TreeEntry | null,
): void {
  const id = crypto.randomUUID();
  workspace.client.send({
    type: "page.create",
    id,
    parentPath: parent?.path ?? null,
    title: "Untitled",
  });
  if (parent !== null) setExpanded(workspace, parent.path, true);
  workspace.ui.update((ui) => ({ ...ui, focusTitle: id }));
  openPageById(workspace, id);
}

export function renamePage(
  workspace: Workspace,
  entry: TreeEntry,
  title: string,
): void {
  const trimmed = title.trim();
  if (trimmed === "" || trimmed === entry.title) return;
  workspace.client.send({
    type: "page.rename",
    path: entry.path,
    title: trimmed,
  });
}

export function setRenaming(workspace: Workspace, path: string | null): void {
  workspace.ui.update((ui) => ({ ...ui, renaming: path }));
}

export function movePage(workspace: Workspace, move: PageMove): void {
  workspace.client.send({ type: "page.move", ...move });
  if (move.parentPath !== null) setExpanded(workspace, move.parentPath, true);
}

export function trashPage(workspace: Workspace, entry: TreeEntry): void {
  workspace.client.send({ type: "page.trash", path: entry.path });
}

export function setFavorite(
  workspace: Workspace,
  entry: TreeEntry,
  favorite: boolean,
): void {
  workspace.client.send({ type: "favorite.set", path: entry.path, favorite });
}

export function showTrash(workspace: Workspace): void {
  workspace.client.send({ type: "trash.list" });
  openDialog(workspace, { kind: "trash" });
}

export function restoreFromTrash(workspace: Workspace, trashId: string): void {
  workspace.client.send({ type: "trash.restore", trashId });
  workspace.client.send({ type: "trash.list" });
}
