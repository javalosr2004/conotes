import { plainMentions } from "@conotes/core";
import type { ChatStatus, ChatSummary, ThreadPlace } from "@conotes/protocol";
import { agentName } from "../agents/agentChoice";
import { showChat } from "../side/panelState";
import { entryById } from "../workspace/pageTree";
import { withNotice } from "../workspace/workspaceUi";
import type { Workspace } from "../workspace/workspace";
import { openInboxItem, openPageThread } from "./inboxActions";
import type { InboxEntry } from "./inboxState";

const choiceKey = "conotes:browser-notices";

function supported(): boolean {
  return "Notification" in window;
}

export function noticesOn(): boolean {
  return (
    supported() &&
    Notification.permission === "granted" &&
    localStorage.getItem(choiceKey) === "on"
  );
}

export function mayAskForNotices(): boolean {
  return supported() && Notification.permission !== "denied" && !noticesOn();
}

export async function askForNotices(): Promise<void> {
  if (!supported()) return;
  const permission = await Notification.requestPermission();
  if (permission === "granted") localStorage.setItem(choiceKey, "on");
}

export function stopNotices(): void {
  localStorage.removeItem(choiceKey);
}

function show(tag: string, title: string, body: string, open: () => void) {
  if (!document.hidden || !noticesOn()) return;
  const notice = new Notification(title, { body, tag });
  notice.onclick = () => {
    window.focus();
    open();
    notice.close();
  };
}

function describe(workspace: Workspace, entry: InboxEntry): string[] | null {
  const { item } = entry;
  if (item.kind === "asking")
    return [`${item.title} needs your answer`, item.text];
  if (item.kind !== "mention") return null;
  const page = entryById(workspace.state.get(), item.pageId)?.title ?? "a page";
  return [`${item.by} mentioned you on ${page}`, plainMentions(item.text)];
}

function cardShown(workspace: Workspace, thread: ThreadPlace): boolean {
  const card = workspace.pages.sessions.get().get(thread.pageId)?.state.get()
    .comments.card;
  return (
    workspace.tabs.get().active === thread.pageId &&
    card?.kind === "thread" &&
    card.threadId === thread.threadId
  );
}

function showThreadNotice(
  workspace: Workspace,
  chat: ChatSummary,
  thread: ThreadPlace,
  open: () => void,
): void {
  const side = workspace.side.get();
  if (cardShown(workspace, thread)) return;
  if (side.open && side.tab === "chats" && side.chatId === chat.id) return;
  const { runtimes } = workspace.agents.state.get();
  const page =
    entryById(workspace.state.get(), thread.pageId)?.title ?? "a page";
  workspace.ui.update((ui) =>
    withNotice(ui, {
      title: `${agentName(runtimes, chat.agent)} finished on ${page}`,
      detail: chat.title,
      action: { label: "Open thread", run: open },
    }),
  );
}

const busy = new Set<ChatStatus>(["running", "asking"]);

export function showBrowserNotices(workspace: Workspace): () => void {
  let known: Set<string> | null = null;
  let statuses = new Map<string, ChatStatus>();
  const inboxChanged = (): void => {
    const entries = workspace.inbox.get().entries;
    const seen = known;
    known = new Set(entries.map((entry) => entry.item.id));
    if (seen === null) return;
    for (const entry of entries) {
      if (!entry.unread || seen.has(entry.item.id)) continue;
      const words = describe(workspace, entry);
      if (words === null) continue;
      show(entry.item.id, words[0] ?? "", words[1] ?? "", () => {
        openInboxItem(workspace, entry.item);
      });
    }
  };
  const chatsChanged = (): void => {
    const { chats, runtimes } = workspace.agents.state.get();
    const before = statuses;
    statuses = new Map(
      [...chats.values()].map((chat) => [chat.id, chat.status]),
    );
    for (const chat of chats.values()) {
      const was = before.get(chat.id);
      if (was === undefined || !busy.has(was) || chat.status !== "idle")
        continue;
      const { thread } = chat;
      const open = (): void => {
        if (thread === undefined) {
          workspace.side.update((panel) => showChat(panel, chat.id));
        } else {
          openPageThread(workspace, thread.pageId, thread.threadId);
        }
      };
      if (thread !== undefined) showThreadNotice(workspace, chat, thread, open);
      show(
        `done:${chat.id}:${chat.updatedAt}`,
        `${agentName(runtimes, chat.agent)} finished`,
        chat.title,
        open,
      );
    }
  };
  chatsChanged();
  const stops = [
    workspace.inbox.subscribe(inboxChanged),
    workspace.agents.state.subscribe(chatsChanged),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}
