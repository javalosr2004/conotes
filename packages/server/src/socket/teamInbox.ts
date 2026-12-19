import type { ServerMessage, ThreadView } from "@conotes/protocol";
type Inbox = Extract<ServerMessage, { type: "inbox.changed" }>;
function ordinary(thread: ThreadView): ThreadView {
  return {
    ...thread,
    comments: thread.comments.map((comment) => {
      const copy = { ...comment };
      delete copy.sentTo;
      return copy;
    }),
  };
}
export function pageContent(message: ServerMessage): ServerMessage {
  if (message.type === "thread.changed")
    return { ...message, thread: ordinary(message.thread) };
  if (message.type === "threads.listed")
    return { ...message, threads: message.threads.map(ordinary) };
  if (message.type === "inbox.changed")
    return {
      ...message,
      chats: [],
      items: message.items.filter(
        ({ item }) => item.kind === "mention" || item.kind === "reply",
      ),
    };
  return message;
}
export class TeamInbox {
  private team?: Inbox;
  private local?: Inbox;
  constructor(private readonly send: (message: ServerMessage) => void) {}
  receive(message: ServerMessage, team: boolean): void {
    if (message.type !== "inbox.changed") {
      this.send(message);
      return;
    }
    if (team) this.team = message;
    else this.local = message;
    this.send({
      v: 1,
      type: "inbox.changed",
      pages: this.team?.pages ?? [],
      chats: this.local?.chats ?? [],
      items: [
        ...(this.team?.items ?? []),
        ...(this.local?.items.filter(({ item }) => "chatId" in item) ?? []),
      ].sort((a, b) => b.item.at.localeCompare(a.item.at)),
    });
  }
}
