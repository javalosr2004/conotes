import type { ServerMessage } from "@conotes/protocol";
import { forgetTabs, openTab } from "../tabs/tabsState";
import { lastPage } from "./lastOpened";
import { entryById, entryByUrl, firstPage, urlFor } from "./pageTree";
import { errorNotice, goneNotice } from "./serverNotices";
import type { Workspace } from "./workspace";
import { reduceWorkspace } from "./workspaceState";
import type { WorkspaceState } from "./workspaceState";
import { openEntry, openDialog } from "./actions";
import { withNotice } from "./workspaceUi";
import { reduceInbox } from "../inbox/inboxState";

function pageIds(state: WorkspaceState): Set<string> {
  const ids = new Set<string>();
  for (const entry of state.entries.values()) {
    if (entry.id !== null) ids.add(entry.id);
  }
  return ids;
}

function closeRemovedPages(
  workspace: Workspace,
  before: WorkspaceState,
  after: WorkspaceState,
): void {
  const present = pageIds(after);
  const removed = new Set(
    [...pageIds(before)].filter((id) => !present.has(id)),
  );
  if (removed.size === 0) return;
  workspace.tabs.update((tabs) => forgetTabs(tabs, (id) => !removed.has(id)));
}

function showPage(workspace: Workspace, message: ServerMessage): void {
  if (message.type !== "chat.event" || message.event.type !== "page.shown") {
    return;
  }
  const entry = workspace.state.get().entries.get(message.event.path);
  if (entry?.kind === "page") openEntry(workspace, entry);
}

function openFirstPage(workspace: Workspace, urlPath: string): void {
  const { pageRoot, startPage } = workspace.place;
  const path = urlPath.startsWith(pageRoot)
    ? urlPath.slice(pageRoot.length)
    : urlPath;
  if (path.startsWith("/settings/computers")) {
    openDialog(workspace, { kind: "computers" });
  }
  if (workspace.tabs.get().active !== null) return;
  const state = workspace.state.get();
  const entryOf = (pageId: string | null) =>
    pageId === null ? undefined : entryById(state, pageId);
  const id =
    (
      entryByUrl(state, path) ??
      entryOf(startPage) ??
      entryOf(lastPage(workspace.id)) ??
      firstPage(state)
    )?.id ?? null;
  if (id === null) return;
  workspace.tabs.update((tabs) => openTab(tabs, id));
}

export function receiveMessage(
  workspace: Workspace,
  message: ServerMessage,
  urlPath: string,
): void {
  workspace.agents.receive(message);
  workspace.jobs.receive(message);
  workspace.inbox.update((inbox) => reduceInbox(inbox, message));
  showPage(workspace, message);
  if (message.type === "error") {
    workspace.pages.receive(message);
    const notice = errorNotice(message);
    if (notice !== null) workspace.ui.update((ui) => withNotice(ui, notice));
    return;
  }
  if (message.type === "page.gone") {
    const { pageId } = message;
    workspace.tabs.update((tabs) => forgetTabs(tabs, (id) => id !== pageId));
    workspace.ui.update((ui) => withNotice(ui, goneNotice(message)));
    return;
  }
  const before = workspace.state.get();
  workspace.state.update((state) => reduceWorkspace(state, message));
  const after = workspace.state.get();
  workspace.runtime.events.receive(message, before);
  workspace.pages.receive(message);
  if (before === after) return;
  closeRemovedPages(workspace, before, after);
  if (before.entries !== after.entries) workspace.pages.showTitles();
  if (before.access !== after.access || before.entries !== after.entries) {
    workspace.pages.refreshAccess();
  }
  if (message.type === "workspace.joined") openFirstPage(workspace, urlPath);
}

export function activeUrl(workspace: Workspace): string | null {
  const active = workspace.tabs.get().active;
  const root = workspace.place.pageRoot;
  if (active === null) return root === "" ? "/" : root;
  const entry = entryById(workspace.state.get(), active);
  return entry === undefined ? null : root + urlFor(entry);
}
