import { chatLiveTail, chatStatus, foldChat, reduceChat } from "@conotes/core";
import type { ChatState, TurnState } from "@conotes/core";
import type {
  ChatSummary,
  LiveChatEvent,
  SavedChatEvent,
} from "@conotes/protocol";
import type { StateFiles } from "../disk/stateFiles";
import type { Subscriber } from "../sync/livePages";
import { RequestError } from "../workspace/requestError";
import {
  appendChatEvents,
  deleteChatFile,
  dropTornLine,
  listChatIds,
  readChatFile,
} from "./chatFiles";

const maxOpenChatsPerTab = 8;
const recentChatsKept = 16;

export const untitledChat = "New chat";

export function now(): string {
  return new Date().toISOString();
}

interface Ended {
  at: string;
  job: string | null;
  failed: boolean;
}

export interface ChatForInbox {
  chatId: string;
  title: string;
  asking: { at: string; text: string } | null;
  ended: Ended | null;
}

interface Chat {
  brief: ChatState;
  ended: Ended | null;
  state: ChatState | null;
  named: boolean;
  updatedAt: string;
  usedAt: number;
  working: boolean;
  queue: Promise<unknown>;
  openers: Set<Subscriber>;
}

function briefOf(state: ChatState): ChatState {
  return { ...state, turns: [] };
}

function isBusy(state: ChatState | null): boolean {
  return (state?.turns ?? []).some(
    (turn) => turn.status === "queued" || turn.status === "running",
  );
}

function endedOf(state: ChatState): Ended | null {
  const turn = state.turns.findLast(
    (item) =>
      item.endedAt !== null &&
      (item.status === "finished" || item.status === "failed"),
  );
  if (turn?.endedAt == null) return null;
  const { trigger } = turn;
  return {
    at: turn.endedAt,
    job:
      trigger.kind === "job" || trigger.kind === "webhook" ? trigger.job : null,
    failed: turn.status === "failed",
  };
}

function askingOf(chat: Chat): ChatForInbox["asking"] {
  const turn = chat.state?.turns.find((item) => item.status === "running");
  for (const part of turn?.parts ?? []) {
    if (part.kind === "permission" && part.status === "waiting") {
      return { at: chat.updatedAt, text: part.title };
    }
    if (part.kind === "question" && part.status === "waiting") {
      return { at: chat.updatedAt, text: part.text };
    }
  }
  return null;
}

function summaryOf(chat: Chat): ChatSummary | null {
  const { brief } = chat;
  if (brief.owner === null || brief.agent === null || brief.createdAt === null)
    return null;
  return {
    id: brief.chatId,
    title: brief.title,
    owner: brief.owner,
    agent: brief.agent,
    status: chat.state === null ? "idle" : chatStatus(chat.state),
    createdAt: brief.createdAt,
    updatedAt: chat.updatedAt,
    ...(brief.thread === null ? {} : { thread: brief.thread }),
  };
}

function shownPart(chat: Chat | undefined): string {
  const summary = chat === undefined ? null : summaryOf(chat);
  if (summary === null) return "";
  const { title, status, agent } = summary;
  return JSON.stringify({ title, status, agent, ended: chat?.ended?.at });
}

function paragraphEnd(draft: string, delta: string): number {
  const tail = draft.slice(-(delta.length + 1));
  const at = tail.lastIndexOf("\n\n");
  return at === -1 ? 0 : draft.length - tail.length + at + 2;
}

export class ChatBook {
  private readonly chats = new Map<string, Chat>();

  constructor(
    private readonly files: StateFiles,
    private readonly tabsOf: (userId: string) => Iterable<Subscriber>,
    private readonly changed: (owner: string) => void = () => undefined,
  ) {}

  async load(): Promise<void> {
    for (const chatId of await listChatIds(this.files)) {
      await dropTornLine(this.files, chatId);
      const events = await readChatFile(this.files, chatId);
      const state = foldChat(chatId, events);
      if (state.owner === null) continue;
      this.chats.set(chatId, {
        brief: briefOf(state),
        ended: endedOf(state),
        state: isBusy(state) ? state : null,
        usedAt: 0,
        working: false,
        named:
          state.title !== untitledChat ||
          events.some((event) => event.type === "chat.renamed"),
        updatedAt: events.at(-1)?.at ?? now(),
        queue: Promise.resolve(),
        openers: new Set(),
      });
    }
  }

  has(chatId: string): boolean {
    return this.chats.has(chatId);
  }

  async state(chatId: string): Promise<ChatState | null> {
    return this.chats.has(chatId)
      ? this.inQueue(chatId, (chat) => Promise.resolve(chat.state))
      : null;
  }

  busyStates(): ChatState[] {
    return [...this.chats.values()].flatMap((chat) =>
      chat.state !== null && isBusy(chat.state) ? [chat.state] : [],
    );
  }

  threadChat(threadId: string, agent: string, owner: string): string | null {
    for (const { brief } of this.chats.values()) {
      if (
        brief.thread?.threadId === threadId &&
        brief.agent?.agent === agent &&
        brief.owner === owner
      ) {
        return brief.chatId;
      }
    }
    return null;
  }

  named(chatId: string): boolean {
    return this.chats.get(chatId)?.named ?? false;
  }

  liveTurn(chatId: string, turnId: string): TurnState | null {
    return (
      this.chats
        .get(chatId)
        ?.state?.turns.find((turn) => turn.turnId === turnId) ?? null
    );
  }

  summaries(userId: string): ChatSummary[] {
    return [...this.chats.values()].flatMap((chat) => {
      const summary = summaryOf(chat);
      return summary?.owner === userId ? [summary] : [];
    });
  }

  inboxOf(userId: string): ChatForInbox[] {
    return [...this.chats.values()].flatMap((chat) =>
      chat.brief.owner === userId
        ? [
            {
              chatId: chat.brief.chatId,
              title: chat.brief.title,
              asking: askingOf(chat),
              ended: chat.ended,
            },
          ]
        : [],
    );
  }

  onRuntime(runtimeId: string, owner?: string): Set<string> {
    return new Set(
      [...this.chats.values()].flatMap((chat) =>
        chat.brief.agent?.runtimeId === runtimeId &&
        (owner === undefined || chat.brief.owner === owner)
          ? [chat.brief.chatId]
          : [],
      ),
    );
  }

  ownedBy(chatId: string, userId: string): void {
    const owner = this.chats.get(chatId)?.brief.owner;
    if (owner === undefined)
      throw new RequestError("not-found", "No such chat");
    if (owner !== userId) {
      throw new RequestError("forbidden", "Only the chat's owner can do that");
    }
  }

  async create(
    chatId: string,
    created: Extract<SavedChatEvent, { type: "chat.created" }>,
    named: boolean,
  ): Promise<boolean> {
    if (this.chats.has(chatId)) return false;
    const state = reduceChat(foldChat(chatId, []), created);
    this.chats.set(chatId, {
      brief: briefOf(state),
      ended: null,
      state,
      usedAt: Date.now(),
      working: false,
      named,
      updatedAt: created.at,
      queue: Promise.resolve(),
      openers: new Set(),
    });
    try {
      await this.inQueue(chatId, () =>
        appendChatEvents(this.files, chatId, [created]),
      );
    } catch (error) {
      this.chats.delete(chatId);
      throw error;
    }
    this.announce(chatId, "");
    return true;
  }

  async append(chatId: string, ...events: SavedChatEvent[]): Promise<void> {
    await this.inQueue(chatId, async (chat) => {
      for (const event of events) await this.save(chatId, chat, event);
    });
  }

  async live(chatId: string, event: LiveChatEvent): Promise<void> {
    await this.inQueue(chatId, async (chat, state) => {
      const next = reduceChat(state, event);
      chat.state = next;
      this.broadcast(chat, chatId, event);
      if (event.type !== "text.delta") return;
      const draft =
        next.turns.find((turn) => turn.turnId === event.turnId)?.draft ?? "";
      const end = paragraphEnd(draft, event.delta);
      if (end > 0) {
        await this.save(chatId, chat, {
          type: "text",
          turnId: event.turnId,
          at: event.at,
          text: draft.slice(0, end),
        });
      }
    });
  }

  async open(listener: Subscriber, chatId: string): Promise<void> {
    this.ownedBy(chatId, listener.userId);
    const open = [...this.chats.values()].filter((chat) =>
      chat.openers.has(listener),
    ).length;
    const chat = this.chats.get(chatId);
    if (chat === undefined || chat.openers.has(listener)) return;
    if (open >= maxOpenChatsPerTab) {
      throw new RequestError("too-large", "This tab has too many chats open");
    }
    await this.inQueue(chatId, async (_chat, state) => {
      const saved = await readChatFile(this.files, chatId);
      listener.send({
        v: 1,
        type: "chat.opened",
        chatId,
        events: [...saved, ...chatLiveTail(state, now())],
      });
      chat.openers.add(listener);
    });
  }

  close(listener: Subscriber, chatId: string): void {
    this.chats.get(chatId)?.openers.delete(listener);
    this.forgetIdle();
  }

  left(listener: Subscriber): void {
    for (const chat of this.chats.values()) chat.openers.delete(listener);
    this.forgetIdle();
  }

  loadedCount(): number {
    return [...this.chats.values()].filter((chat) => chat.state !== null)
      .length;
  }

  async remove(chatId: string): Promise<void> {
    const chat = this.chats.get(chatId);
    if (chat === undefined) return;
    const owner = chat.brief.owner;
    this.chats.delete(chatId);
    await chat.queue;
    await deleteChatFile(this.files, chatId);
    if (owner === null) return;
    this.changed(owner);
    for (const tab of this.tabsOf(owner)) {
      tab.send({ v: 1, type: "chat.removed", chatId });
    }
  }

  async idle(): Promise<void> {
    await Promise.all([...this.chats.values()].map((chat) => chat.queue));
  }

  private async save(
    chatId: string,
    chat: Chat,
    event: SavedChatEvent,
  ): Promise<void> {
    const before = shownPart(chat);
    const draft =
      "turnId" in event && event.type !== "text"
        ? (chat.state?.turns.find((turn) => turn.turnId === event.turnId)
            ?.draft ?? "")
        : "";
    const events: SavedChatEvent[] =
      draft === "" || !("turnId" in event)
        ? [event]
        : [
            { type: "text", turnId: event.turnId, at: event.at, text: draft },
            event,
          ];
    await appendChatEvents(this.files, chatId, events);
    for (const saved of events) {
      if (chat.state === null) throw new Error("A chat changed while unloaded");
      const state = reduceChat(chat.state, saved);
      chat.state = state;
      chat.brief = briefOf(state);
      if (saved.type === "chat.renamed") chat.named = true;
      if (saved.type === "turn.finished" || saved.type === "turn.failed") {
        chat.ended = endedOf(state);
      }
      chat.updatedAt = saved.at;
      this.broadcast(chat, chatId, saved);
    }
    this.announce(chatId, before);
  }

  private broadcast(
    chat: Chat,
    chatId: string,
    event: SavedChatEvent | LiveChatEvent,
  ): void {
    for (const tab of chat.openers) {
      tab.send({ v: 1, type: "chat.event", chatId, event });
    }
  }

  private announce(chatId: string, before: string): void {
    const chat = this.chats.get(chatId);
    const summary = chat === undefined ? null : summaryOf(chat);
    if (summary === null || shownPart(chat) === before) return;
    for (const tab of this.tabsOf(summary.owner)) {
      tab.send({ v: 1, type: "chat.changed", chat: summary });
    }
    this.changed(summary.owner);
  }

  private inQueue<T>(
    chatId: string,
    work: (chat: Chat, state: ChatState) => Promise<T>,
  ): Promise<T> {
    const chat = this.chats.get(chatId);
    if (chat === undefined) {
      return Promise.reject(new RequestError("not-found", "No such chat"));
    }
    const result = chat.queue.then(async () => {
      chat.usedAt = Date.now();
      chat.working = true;
      try {
        chat.state ??= foldChat(chatId, await readChatFile(this.files, chatId));
        return await work(chat, chat.state);
      } finally {
        chat.working = false;
        this.forgetIdle();
      }
    });
    chat.queue = result.catch(() => undefined);
    return result;
  }

  private forgetIdle(): void {
    const idle = [...this.chats.values()]
      .filter(
        (chat) =>
          chat.state !== null &&
          !chat.working &&
          chat.openers.size === 0 &&
          !isBusy(chat.state),
      )
      .sort((a, b) => b.usedAt - a.usedAt);
    for (const chat of idle.slice(recentChatsKept)) chat.state = null;
  }
}
