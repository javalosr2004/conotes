import { randomUUID } from "node:crypto";
import type { AgentChoice, ThreadPlace } from "@conotes/protocol";
import { now } from "../chats/chatBook";
import type { ChatBook } from "../chats/chatBook";

export class ThreadChats {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly chats: ChatBook) {}

  open(
    thread: ThreadPlace,
    owner: string,
    agent: AgentChoice,
    title: string,
  ): Promise<string> {
    const result = this.queue.then(async () => {
      const known = this.chats.threadChat(thread.threadId, agent.agent, owner);
      if (known !== null) return known;
      const chatId = randomUUID();
      await this.chats.create(
        chatId,
        { type: "chat.created", at: now(), title, owner, agent, thread },
        true,
      );
      return chatId;
    });
    this.queue = result.catch(() => undefined);
    return result;
  }
}
