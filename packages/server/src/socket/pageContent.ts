import type { ServerMessage, ThreadView } from "@conotes/protocol";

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
