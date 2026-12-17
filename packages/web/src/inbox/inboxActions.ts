import type { InboxItem, SeenTarget } from "@conotes/protocol";
import { showCard } from "../comments/commentActions";
import { showChat } from "../side/panelState";
import { openPageById } from "../workspace/actions";
import type { Workspace } from "../workspace/workspace";
import { waitingCount } from "./inboxState";

const threadTries = 50;

function openThread(
  workspace: Workspace,
  pageId: string,
  threadId: string,
  tries: number,
): void {
  const session = workspace.pages.sessions.get().get(pageId);
  if (session?.state.get().comments.threads != null) {
    showCard(session, { kind: "thread", threadId });
    return;
  }
  if (tries <= 0) return;
  setTimeout(() => {
    openThread(workspace, pageId, threadId, tries - 1);
  }, 100);
}

export function openPageThread(
  workspace: Workspace,
  pageId: string,
  threadId: string | null,
): void {
  openPageById(workspace, pageId);
  if (threadId !== null) openThread(workspace, pageId, threadId, threadTries);
}

export function openInboxItem(workspace: Workspace, item: InboxItem): void {
  if (item.kind === "asking" || item.kind === "job") {
    workspace.side.update((panel) => showChat(panel, item.chatId));
    return;
  }
  openPageThread(workspace, item.pageId, item.threadId);
}

function shownTargets(workspace: Workspace): SeenTarget[] {
  const inbox = workspace.inbox.get();
  const targets: SeenTarget[] = [];
  const active = workspace.tabs.get().active;
  if (active !== null && inbox.pages.has(active)) {
    targets.push({ kind: "page", pageId: active });
  }
  const side = workspace.side.get();
  if (
    side.open &&
    side.tab === "chats" &&
    !side.listing &&
    side.jobForm === null &&
    side.chatId !== null &&
    inbox.chats.has(side.chatId)
  ) {
    targets.push({ kind: "chat", chatId: side.chatId });
  }
  return targets;
}

export function markShownSeen(workspace: Workspace): () => void {
  const title = document.title;
  let sent = "";
  const check = (): void => {
    const count = waitingCount(workspace.inbox.get());
    document.title = count > 0 ? `(${String(count)}) ${title}` : title;
    if (document.visibilityState !== "visible") return;
    const targets = shownTargets(workspace);
    const key = JSON.stringify(targets);
    if (key === sent) return;
    sent = key;
    for (const target of targets) {
      workspace.client.send({ type: "seen.mark", target });
    }
  };
  check();
  const stops = [
    workspace.inbox.subscribe(check),
    workspace.tabs.subscribe(check),
    workspace.side.subscribe(check),
  ];
  document.addEventListener("visibilitychange", check);
  return () => {
    for (const stop of stops) stop();
    document.removeEventListener("visibilitychange", check);
    document.title = title;
  };
}
