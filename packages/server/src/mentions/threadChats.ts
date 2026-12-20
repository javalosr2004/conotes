import { randomUUID } from "node:crypto";
import type { AgentChoice, ThreadPlace } from "@conotes/protocol";
import { chatTitleFrom } from "@conotes/core";
import { now, untitledChat } from "../chats/chatBook";
import type { ChatBook } from "../chats/chatBook";

export class ThreadChats {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly chats: ChatBook) {}

  async join(chatId: string, owner: string): Promise<string> {
    this.chats.ownedBy(chatId, owner);
    return Promise.resolve(chatId);
  }

  open(
    thread: ThreadPlace,
    owner: string,
    agent: AgentChoice,
    request: string,
  ): Promise<string> {
    const result = this.queue.then(async () => {
      const known = this.chats.threadChat(thread.threadId, agent.agent, owner);
      if (known !== null) return known;
      const chatId = randomUUID();
      const title = chatTitleFrom(request) ?? untitledChat;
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
