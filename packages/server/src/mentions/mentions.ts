import { randomUUID } from "node:crypto";
import {
  chatTitleFrom,
  mentionsInDoc,
  mentionsInText,
  plainMentions,
} from "@conotes/core";
import type { Mention } from "@conotes/core";
import type { Thread, TurnTrigger } from "@conotes/protocol";
import type { Step } from "prosemirror-transform";
import { now, untitledChat } from "../chats/chatBook";
import type { AgentContext, RunningTurn } from "../agents/agentContext";
import type { Inbox } from "../inbox/inbox";
import type { Author, LivePage } from "../sync/livePage";
import { agentRuntimeFor } from "./agentRuntime";
import { SeenMentions } from "./seenMentions";

type Comment = Thread["comments"][number];
type MentionTrigger = Extract<TurnTrigger, { kind: "mention" }>;

export interface MentionParts {
  context: AgentContext;
  inbox: Inbox;
  turnOf: (turnId: string) => RunningTurn | null;
  handoffRefusal: (runtimeId: string, chain: string) => string | null;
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

export class Mentions {
  private readonly seen: SeenMentions;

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
    const sentTo =
      comment.sentTo === undefined
        ? null
        : await this.parts.context.chats.state(comment.sentTo.chatId);
    await this.startAgents(
      mentions.filter(
        (mention) =>
          mention.target.kind !== "agent" ||
          mention.target.id !== sentTo?.agent?.agent,
      ),
      origin,
      where,
    );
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
    void this.inPage(page.id, added, origin).catch((error: unknown) => {
      console.error("Could not act on a mention", error);
    });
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
      const where: Where = {
        pageId,
        threadId: null,
        commentId: null,
        text: mention.context,
      };
      if (mention.target.kind === "person") {
        if (mention.target.id === origin.userId && origin.turn === null)
          continue;
        await this.notify(
          mention.target.id,
          "mention",
          mention.id ?? randomUUID(),
          origin,
          where,
        );
      }
    }
    await this.startAgents(added, origin, {
      pageId,
      threadId: null,
      commentId: null,
      text: added[0]?.context ?? "",
    });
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

  private async startAgents(
    mentions: readonly Mention[],
    origin: Origin,
    where: Where,
  ): Promise<void> {
    const agents = new Map(
      mentions.flatMap((mention) =>
        mention.target.kind === "agent"
          ? [[mention.target.id, mention.label.replace(/^@/, "")] as const]
          : [],
      ),
    );
    for (const [agent, name] of agents) {
      if (origin.turn?.agent.agent === agent) continue;
      await this.startAgent(agent, name, origin, where);
    }
  }

  private async startAgent(
    agent: string,
    name: string,
    origin: Origin,
    where: Where,
  ): Promise<void> {
    const { context } = this.parts;
    if (!context.isMember(origin.userId)) return;
    const runtimeId = agentRuntimeFor(
      context.runtimes.summaries(origin.userId),
      origin.userId,
      agent,
      origin.turn?.runtimeId ?? null,
    );
    if (runtimeId === null) return;
    const chain = origin.turn?.chain ?? null;
    const refusal =
      chain === null ? null : this.parts.handoffRefusal(runtimeId, chain);
    if (origin.turn !== null && refusal !== null) {
      await this.stopChain(origin.turn, name, refusal, where);
      return;
    }
    const chatId = randomUUID();
    const turnId = randomUUID();
    await context.chats.create(
      chatId,
      {
        type: "chat.created",
        at: now(),
        title: chatTitleFrom(snippet(where.text)) ?? untitledChat,
        owner: origin.userId,
        agent: { runtimeId, agent },
      },
      true,
    );
    const trigger: MentionTrigger = {
      kind: "mention",
      pageId: where.pageId,
      threadId: where.threadId,
      commentId: where.commentId,
      by: origin.by,
      text: where.text.slice(0, 20_000) || "@",
      ...(chain === null ? {} : { chain }),
    };
    await this.parts.queue(chatId, turnId, origin.userId, trigger);
  }

  private async stopChain(
    turn: RunningTurn,
    name: string,
    refusal: string,
    where: Where,
  ): Promise<void> {
    const note = `I did not hand this to @${name}: ${refusal}. Mention it yourself to keep going.`;
    if (where.threadId !== null) {
      await this.parts
        .replyInThread(turn, where.threadId, note)
        .catch(() => undefined);
      return;
    }
    await this.parts.context.chats.append(turn.chatId, {
      type: "text",
      turnId: turn.turnId,
      at: now(),
      text: note,
    });
  }
}
