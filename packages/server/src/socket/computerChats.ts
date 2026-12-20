import type {
  ClientMessage,
  ServerMessage,
  ThreadView,
} from "@conotes/protocol";
import { RequestError } from "../workspace/requestError";
import { pageReply, pageRequest } from "./teamPages";

function refuse(): never {
  throw new RequestError(
    "forbidden",
    "A computer reaches only the chats that run on it",
  );
}

export class ComputerChats {
  private readonly chats = new Set<string>();
  private readonly jobs = new Map<string, string>();

  constructor(private readonly runtimeId: string) {}

  shown(message: ServerMessage): ServerMessage | null {
    if (message.type === "chats.listed") {
      const chats = message.chats.filter(({ agent }) => this.runs(agent));
      this.chats.clear();
      for (const { id } of chats) this.chats.add(id);
      return { ...message, chats };
    }
    if (message.type === "chat.changed") {
      const { id, agent } = message.chat;
      if (this.runs(agent)) {
        this.chats.add(id);
        return message;
      }
      return this.chats.delete(id)
        ? { v: 1, type: "chat.removed", chatId: id }
        : null;
    }
    if (message.type === "chat.removed")
      return this.chats.delete(message.chatId) ? message : null;
    if ("chatId" in message)
      return this.chats.has(message.chatId) ? message : null;
    if (message.type === "runtimes.listed")
      return {
        ...message,
        runtimes: message.runtimes.filter(({ id }) => id === this.runtimeId),
      };
    if (message.type === "runtime.changed")
      return message.runtime.id === this.runtimeId ? message : null;
    if (message.type === "jobs.listed") {
      const jobs = message.jobs.filter(({ chatId }) => this.chats.has(chatId));
      this.jobs.clear();
      for (const { id, chatId } of jobs) this.jobs.set(id, chatId);
      return { ...message, jobs };
    }
    if (message.type === "job.changed") {
      if (!this.chats.has(message.job.chatId)) return null;
      this.jobs.set(message.job.id, message.job.chatId);
      return message;
    }
    if (message.type === "job.removed")
      return this.jobs.delete(message.jobId) ? message : null;
    if (message.type === "inbox.changed")
      return {
        ...message,
        chats: message.chats.filter((id) => this.chats.has(id)),
        items: message.items.filter(
          ({ item }) => !("chatId" in item) || this.chats.has(item.chatId),
        ),
      };
    if (message.type === "thread.changed")
      return { ...message, thread: this.thread(message.thread) };
    if (message.type === "threads.listed")
      return {
        ...message,
        threads: message.threads.map((thread) => this.thread(thread)),
      };
    return message.type === "places.shown" ||
      message.type === "error" ||
      pageReply(message)
      ? message
      : null;
  }

  check(message: ClientMessage): void {
    if (message.type === "chat.create" || message.type === "job.create") {
      if (!this.runs(message.agent)) refuse();
      return;
    }
    if (message.type === "chat.setAgent" && !this.runs(message.agent)) refuse();
    if ("chatId" in message) {
      this.checkChat(message.chatId);
      return;
    }
    if ("jobId" in message) {
      this.checkChat(this.jobs.get(message.jobId) ?? "");
      return;
    }
    if (
      message.type === "places.show" ||
      message.type === "runtime.configure"
    ) {
      if (message.runtimeId !== this.runtimeId) refuse();
      return;
    }
    if (message.type === "seen.mark" && message.target.kind === "chat") {
      this.checkChat(message.target.chatId);
      return;
    }
    if (
      (message.type === "comment.create" || message.type === "comment.reply") &&
      message.toAgent !== null
    ) {
      if ("chatId" in message.toAgent) this.checkChat(message.toAgent.chatId);
      else if (!this.runs(message.toAgent.agent)) refuse();
      return;
    }
    pageRequest(message, false);
  }

  private runs(agent: { runtimeId: string }): boolean {
    return agent.runtimeId === this.runtimeId;
  }

  private checkChat(chatId: string): void {
    if (!this.chats.has(chatId)) refuse();
  }

  private thread(thread: ThreadView): ThreadView {
    return {
      ...thread,
      comments: thread.comments.map((comment) => {
        const copy = { ...comment };
        if (copy.sentTo && !this.chats.has(copy.sentTo.chatId))
          delete copy.sentTo;
        return copy;
      }),
    };
  }
}
