import { typedMentions } from "./typedMentions";
import type { Subscriber } from "../sync/livePages";
import { randomUUID } from "node:crypto";
import {
  chatTitleFrom,
  mentionMarkdown,
  mentionsInDoc,
  mentionsInText,
  plainMentions,
} from "@conotes/core";
import type { Mention } from "@conotes/core";
import type { ClientMessage, Thread, TurnTrigger } from "@conotes/protocol";
import type { Step } from "prosemirror-transform";
import { now, untitledChat } from "../chats/chatBook";
import type { AgentContext, RunningTurn } from "../agents/agentContext";
import type { Inbox } from "../inbox/inbox";
import type { Author, LivePage } from "../sync/livePage";
import { RequestError } from "../workspace/requestError";
import { agentRuntimeFor } from "./agentRuntime";
import { SeenMentions } from "./seenMentions";
import type { ThreadChats } from "./threadChats";

type Comment = Thread["comments"][number];
type MentionTrigger = Extract<TurnTrigger, { kind: "mention" }>;
type SendMention = Extract<ClientMessage, { type: "mention.send" }>;

const waitsMs = 24 * 60 * 60_000;

export interface MentionParts {
  context: AgentContext;
  inbox: Inbox;
  turnOf: (turnId: string) => RunningTurn | null;
  handoffRefusal: (runtimeId: string, chain: string) => string | null;
  firstRefusalOn: (chain: string, pageId: string) => boolean;
  threadChats: ThreadChats;
  mentionThread: (
    pageId: string,
    mentionId: string,
    author: Comment["author"],
    body: string,
  ) => Promise<{ threadId: string; commentId: string } | null>;
  queue: (
    chatId: string,
    turnId: string,
    startedBy: string,
    trigger: TurnTrigger,
  ) => Promise<void>;
  replyInThread: (
    turn: RunningTurn,
    threadId: string,
    body: string,
  ) => Promise<void>;
}

interface Origin {
  userId: string;
  by: string;
  turn: RunningTurn | null;
}

interface Where {
  pageId: string;
  threadId: string | null;
  commentId: string | null;
  text: string;
}

type InThread = Where & { threadId: string };

function snippet(text: string): string {
  return plainMentions(text).replace(/\s+/g, " ").trim().slice(0, 500);
}

function mayHoldMention(steps: readonly Step[]): boolean {
  return steps.some((step) =>
    JSON.stringify(step.toJSON()).includes('"mention:'),
  );
}

function idsOf(mentions: readonly Mention[]): string[] {
  return mentions.flatMap((mention) => mention.id ?? []);
}

export function requestOf(mention: Mention): string {
  const link = mentionMarkdown(mention.label, mention.target);
  const at = mention.context.indexOf(mention.label);
  if (at < 0 || mention.context.length > 10_000) return link;
  const after = mention.context.slice(at + mention.label.length);
  return `${mention.context.slice(0, at)}${link}${after}`;
}

export class Mentions {
  private readonly seen: SeenMentions;
  private readonly waiting = new Map<string, { userId: string; at: number }>();

  constructor(private readonly parts: MentionParts) {
    this.seen = new SeenMentions(parts.context.state);
  }

  load(): Promise<void> {
    return this.seen.load();
  }

  pageLoaded(page: LivePage): void {
    this.seen.see(page.id, idsOf(mentionsInDoc(page.doc)));
  }

  async commented(
    pageId: string,
    thread: Thread,
    comment: Comment,
    turn: RunningTurn | null,
    pagesOnly = false,
  ): Promise<void> {
    const { author } = comment;
    const writer = author.kind === "person" ? author.userId : null;
    this.parts.inbox.commented(pageId, comment.createdAt, writer);
    const origin: Origin = {
      userId: author.kind === "person" ? author.userId : author.onBehalfOf,
      by: author.name,
      turn,
    };
    const where: Where = {
      pageId,
      threadId: thread.id,
      commentId: comment.id,
      text: comment.body,
    };
    const mentions = mentionsInText(comment.body);
    const told = new Set<string>(writer === null ? [] : [writer]);
    for (const mention of mentions) {
      if (mention.target.kind !== "person" || told.has(mention.target.id)) {
        continue;
      }
      told.add(mention.target.id);
      await this.notify(
        mention.target.id,
        "mention",
        comment.id,
        origin,
        where,
      );
    }
    const others = thread.comments.flatMap((item) =>
      item.id === comment.id
        ? []
        : [
            item.author.kind === "person"
              ? item.author.userId
              : item.author.onBehalfOf,
          ],
    );
    for (const userId of new Set(others)) {
      if (told.has(userId)) continue;
      told.add(userId);
      await this.notify(userId, "reply", comment.id, origin, where);
    }
    if (pagesOnly || turn?.pageEdit) return;
    await this.inComment(mentions, origin, where, comment);
  }

  async localComment(
    where: Where,
    userId: string,
    turn: RunningTurn | null,
    comment?: Comment,
  ): Promise<void> {
    await this.inComment(
      mentionsInText(where.text),
      {
        userId,
        turn,
        by: turn?.agentName ?? this.parts.context.nameOf(userId),
      },
      where,
      comment,
    );
  }

  private async inComment(
    mentions: Mention[],
    origin: Origin,
    where: Where,
    comment?: Comment,
  ): Promise<void> {
    const sentTo =
      comment?.sentTo === undefined
        ? null
        : await this.parts.context.chats.state(comment.sentTo.chatId);
    for (const mention of this.agentsIn(mentions, origin)) {
      if (mention.target.id === sentTo?.agent?.agent) continue;
      await this.startAgent(mention, origin, where);
    }
  }

  pageChanged(
    page: LivePage,
    steps: readonly Step[],
    before: LivePage["doc"],
    author: Author,
  ): void {
    if (!mayHoldMention(steps)) return;
    const there = new Set(idsOf(mentionsInDoc(before)));
    const mentions = mentionsInDoc(page.doc);
    const fresh = new Set(
      this.seen.see(page.id, idsOf(mentions)).filter((id) => !there.has(id)),
    );
    if (fresh.size === 0) return;
    const turn =
      author.turnId === undefined ? null : this.parts.turnOf(author.turnId);
    if (author.turnId !== undefined && turn === null) return;
    if (turn === null && !this.isPersonTab(author)) return;
    const added = mentions.filter(
      (mention) => mention.id !== null && fresh.delete(mention.id),
    );
    const origin: Origin = {
      userId: turn?.startedBy.userId ?? author.userId,
      by: turn?.agentName ?? this.parts.context.nameOf(author.userId),
      turn,
    };
    if (turn?.pageEdit) {
      turn.pageEdit.marks = added.flatMap((m) =>
        m.target.kind === "agent" && m.id
          ? [{ pageId: page.id, id: m.id, agent: m.target.id }]
          : [],
      );
    }
    if (
      turn === null &&
      ![...this.parts.context.tabs()].some(
        (t) => t.clientId === author.clientId && t.pagesOnly,
      )
    )
      this.waitToSend(page.id, added, author.userId);
    void this.inPage(page.id, added, origin).catch((error: unknown) => {
      console.error("Could not act on a mention", error);
    });
  }

  private readonly typedHere = new WeakMap<Subscriber, Map<string, Mention>>();
  typed(
    listener: Subscriber,
    message: Extract<ClientMessage, { type: "page.steps" }>,
  ): void {
    if (message.clientId !== listener.clientId) return;
    const typed = this.typedHere.get(listener) ?? new Map<string, Mention>();
    this.typedHere.set(listener, typed);
    for (const mention of typedMentions(message.steps)) {
      typed.set(JSON.stringify([message.pageId, mention.id]), mention);
    }
  }
  async handoff(
    turn: RunningTurn,
    pageId: string,
    added: Mention[],
  ): Promise<void> {
    await this.inPage(pageId, added, {
      turn,
      userId: turn.startedBy.userId,
      by: turn.agentName,
    });
  }
  async send(
    userId: string,
    request: SendMention,
    listener?: Subscriber,
  ): Promise<void> {
    const { pageId, mentionId } = request;
    const key = JSON.stringify([pageId, mentionId]);
    if (this.parts.context.teamEdits) {
      const pending = listener ? this.typedHere.get(listener) : undefined;
      const waiting = pending?.get(key);
      if (!waiting)
        throw new RequestError(
          "not-found",
          "That mention is not waiting to go",
        );
      pending?.delete(key);
      const typed = { ...waiting, context: request.text ?? waiting.context };
      await this.startAgent(
        typed,
        { userId, turn: null, by: this.parts.context.nameOf(userId) },
        { pageId, threadId: null, commentId: null, text: typed.context },
      );
      return;
    }
    const doc = this.parts.context.pages.liveDoc(pageId);
    const mention =
      doc === null
        ? undefined
        : mentionsInDoc(doc).find((item) => item.id === mentionId);
    if (this.waiting.get(key)?.userId !== userId || mention === undefined) {
      throw new RequestError("not-found", "That mention is not waiting to go");
    }
    this.waiting.delete(key);
    const origin = {
      userId,
      by: this.parts.context.nameOf(userId),
      turn: null,
    };
    await this.startAgent(mention, origin, {
      pageId,
      threadId: null,
      commentId: null,
      text: mention.context,
    });
  }

  private waitToSend(
    pageId: string,
    mentions: readonly Mention[],
    userId: string,
  ): void {
    const now = Date.now();
    for (const [key, item] of this.waiting) {
      if (now - item.at > waitsMs) this.waiting.delete(key);
    }
    for (const mention of mentions) {
      if (mention.target.kind !== "agent" || mention.id === null) continue;
      this.waiting.set(JSON.stringify([pageId, mention.id]), {
        userId,
        at: now,
      });
    }
  }

  private isPersonTab(author: Author): boolean {
    return [...this.parts.context.tabs()].some(
      (tab) => tab.clientId === author.clientId && tab.userId === author.userId,
    );
  }

  private async inPage(
    pageId: string,
    added: readonly Mention[],
    origin: Origin,
  ): Promise<void> {
    for (const mention of added) {
      if (mention.target.kind !== "person") continue;
      if (mention.target.id === origin.userId && origin.turn === null) continue;
      await this.notify(
        mention.target.id,
        "mention",
        mention.id ?? randomUUID(),
        origin,
        { pageId, threadId: null, commentId: null, text: mention.context },
      );
    }
    if (origin.turn === null || origin.turn.pageEdit) return;
    for (const mention of this.agentsIn(added, origin)) {
      await this.startAgent(mention, origin, {
        pageId,
        threadId: null,
        commentId: null,
        text: mention.context,
      });
    }
  }

  private async threadAt(
    pageId: string,
    mention: Mention,
    origin: Origin,
    body: string,
  ): Promise<InThread | null> {
    if (mention.id === null) return null;
    const { turn } = origin;
    const team = this.parts.context.teamEdits;
    const placed = team
      ? await team.place(turn, pageId, mention.id, body)
      : await this.parts.mentionThread(
          pageId,
          mention.id,
          turn === null
            ? { kind: "person", userId: origin.userId, name: origin.by }
            : {
                kind: "agent",
                agent: turn.agent.agent,
                onBehalfOf: turn.startedBy.userId,
                name: turn.agentName,
              },
          body,
        );
    return placed === null
      ? null
      : { pageId, ...placed, text: mention.context };
  }

  private notify(
    userId: string,
    kind: "mention" | "reply",
    id: string,
    origin: Origin,
    where: Where,
  ): Promise<void> {
    const text = snippet(where.text);
    const common = {
      id: `${kind}:${id}:${userId}`,
      at: now(),
      pageId: where.pageId,
      by: origin.by,
      text,
    };
    return this.parts.inbox.notify(
      userId,
      kind === "reply" && where.threadId !== null
        ? { kind, ...common, threadId: where.threadId }
        : { kind: "mention", ...common, threadId: where.threadId },
    );
  }

  private agentsIn(mentions: readonly Mention[], origin: Origin): Mention[] {
    const seen = new Set<string>();
    return mentions.filter((mention) => {
      const agent = mention.target.id;
      if (mention.target.kind !== "agent" || seen.has(agent)) return false;
      seen.add(agent);
      return origin.turn?.agent.agent !== agent;
    });
  }

  private async startAgent(
    mention: Mention,
    origin: Origin,
    at: Where,
  ): Promise<void> {
    const { context } = this.parts;
    const agent = mention.target.id;
    if (!context.isMember(origin.userId)) return;
    const runtimeId = agentRuntimeFor(
      context.runtimes.summaries(origin.userId),
      origin.userId,
      agent,
      origin.turn?.runtimeId ?? null,
    );
    if (runtimeId === null) return;
    const { turn } = origin;
    const refusal =
      turn === null ? null : this.parts.handoffRefusal(runtimeId, turn.chain);
    if (turn !== null && refusal !== null) {
      if (!this.parts.firstRefusalOn(turn.chain, at.pageId)) return;
      const name = mention.label.replace(/^@/, "");
      const note = `I did not hand this to @${name}: ${refusal}. Mention it yourself to keep going.`;
      await (
        at.threadId === null
          ? this.threadAt(at.pageId, mention, origin, note)
          : this.parts.replyInThread(turn, at.threadId, note)
      ).catch(() => undefined);
      return;
    }
    const where =
      at.threadId === null
        ? await this.threadAt(at.pageId, mention, origin, requestOf(mention))
        : { ...at, threadId: at.threadId };
    if (where === null) return;
    const chatId = await this.parts.threadChats.open(
      { pageId: where.pageId, threadId: where.threadId },
      origin.userId,
      { runtimeId, agent },
      chatTitleFrom(snippet(where.text)) ?? untitledChat,
    );
    const trigger: MentionTrigger = {
      kind: "mention",
      pageId: where.pageId,
      threadId: where.threadId,
      commentId: where.commentId,
      by: origin.by,
      text: where.text.slice(0, 20_000) || "@",
      ...(turn === null ? {} : { chain: turn.chain }),
    };
    await this.parts.queue(chatId, randomUUID(), origin.userId, trigger);
  }
}
