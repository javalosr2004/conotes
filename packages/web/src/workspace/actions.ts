import { instructionsName, templatesFolder } from "@conotes/core";
import type { TreeEntry } from "@conotes/protocol";
import { closeTab, openTab } from "../tabs/tabsState";
import { parentOf } from "./pageTree";
import type { Workspace } from "./workspace";
import { toggleExpanded } from "./workspaceUi";
import type { Dialog } from "./workspaceUi";

export interface PageMove {
  path: string;
  parent: string | null;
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
  if (entry.kind === "page" && entry.id !== null) {
    openPageById(workspace, entry.id);
  } else {
    openDialog(workspace, { kind: "file", path: entry.path });
  }
}

export function openWorkspacePath(workspace: Workspace, path: string): void {
  const entries = workspace.state.get().entries;
  const clean = decodeURI(path).replace(/^\.?\//, "");
  const entry = entries.get(clean) ?? entries.get(clean.replace(/\.md$/, ""));
  if (entry !== undefined) openEntry(workspace, entry);
}

export function closePage(workspace: Workspace, pageId: string): void {
  workspace.tabs.update((tabs) => closeTab(tabs, pageId));
}

export function createPage(
  workspace: Workspace,
  parent: TreeEntry | null,
  template: TreeEntry | null = null,
): void {
  const pageId = crypto.randomUUID();
  const at = { pageId, parent: parent?.path ?? null };
  workspace.client.send(
    template === null
      ? { type: "page.create", ...at, title: "Untitled" }
      : {
          type: "page.fromTemplate",
          ...at,
          template: template.path,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
  );
  if (parent !== null) setExpanded(workspace, parent.path, true);
  workspace.ui.update((ui) => ({ ...ui, focusTitle: pageId }));
  openPageById(workspace, pageId);
}

export function createTemplate(workspace: Workspace): void {
  const pageId = crypto.randomUUID();
  workspace.client.send({
    type: "page.create",
    pageId,
    parent: templatesFolder,
    title: "Untitled",
  });
  workspace.ui.update((ui) => ({ ...ui, focusTitle: pageId }));
  openPageById(workspace, pageId);
}

export function createInstructions(workspace: Workspace): void {
  const pageId = crypto.randomUUID();
  workspace.client.send({
    type: "page.create",
    pageId,
    parent: null,
    title: instructionsName,
  });
  openPageById(workspace, pageId);
}

export function saveAsTemplate(workspace: Workspace, entry: TreeEntry): void {
  const pageId = crypto.randomUUID();
  workspace.client.send({
    type: "page.saveAsTemplate",
    pageId,
    path: entry.path,
  });
  openPageById(workspace, pageId);
}

export function renamePage(
  workspace: Workspace,
  entry: TreeEntry,
  title: string,
): void {
  const trimmed = title.trim() || "Untitled";
  if (trimmed === entry.title) return;
  workspace.client.send({
    type: "page.rename",
    path: entry.path,
    title: trimmed,
  });
}

export function setPageIcon(
  workspace: Workspace,
  entry: TreeEntry,
  icon: string | null,
): void {
  if ((entry.icon ?? null) === icon) return;
  workspace.client.send({ type: "page.setIcon", path: entry.path, icon });
}

export function setRenaming(workspace: Workspace, path: string | null): void {
  workspace.ui.update((ui) => ({ ...ui, renaming: path }));
}

export function movePage(workspace: Workspace, move: PageMove): void {
  workspace.client.send({ type: "page.move", ...move });
  if (move.parent !== null) setExpanded(workspace, move.parent, true);
}

export function trashPage(workspace: Workspace, entry: TreeEntry): void {
  workspace.client.send({ type: "page.trash", path: entry.path });
}

export function setFavorite(
  workspace: Workspace,
  entry: TreeEntry,
  favorite: boolean,
): void {
  if (entry.id === null) return;
  workspace.client.send({ type: "favorite.set", pageId: entry.id, favorite });
}

export function showTrash(workspace: Workspace): void {
  workspace.client.send({ type: "trash.list" });
  openDialog(workspace, { kind: "trash" });
}

export function restoreFromTrash(workspace: Workspace, trashId: string): void {
  workspace.client.send({ type: "trash.restore", trashId });
  workspace.client.send({ type: "trash.list" });
}
