import { randomUUID } from "node:crypto";
import {
  chatTitleFrom,
  mentionsInDoc,
  mentionsInText,
  newMentions,
  plainMentions,
} from "@conotes/core";
import type { Mention } from "@conotes/core";
import { maxHops } from "@conotes/protocol";
import type { Thread, TurnTrigger } from "@conotes/protocol";
import type { Step } from "prosemirror-transform";
import { now, untitledChat } from "../chats/chatBook";
import type { AgentContext, RunningTurn } from "../agents/agentContext";
import type { Inbox } from "../inbox/inbox";
import type { Author, LivePage } from "../sync/livePage";
import { agentRuntimeFor } from "./agentRuntime";

type Comment = Thread["comments"][number];
type MentionTrigger = Extract<TurnTrigger, { kind: "mention" }>;

export interface MentionParts {
  context: AgentContext;
  inbox: Inbox;
  turnOf: (turnId: string) => RunningTurn | null;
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

export class Mentions {
  constructor(private readonly parts: MentionParts) {}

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
    await this.startAgents(mentions, origin, where);
  }

  pageChanged(
    page: LivePage,
    steps: readonly Step[],
    before: LivePage["doc"],
    author: Author,
  ): void {
    if (!mayHoldMention(steps)) return;
    const turn =
      author.turnId === undefined ? null : this.parts.turnOf(author.turnId);
    if (author.turnId !== undefined && turn === null) return;
    if (turn === null && !this.isPersonTab(author)) return;
    const added = newMentions(mentionsInDoc(before), mentionsInDoc(page.doc));
    if (added.length === 0) return;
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
          randomUUID(),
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

  private hopsAfter(turn: RunningTurn | null): number {
    if (turn === null) return 0;
    const trigger = this.parts.context.chats.liveTurn(
      turn.chatId,
      turn.turnId,
    )?.trigger;
    return (trigger?.kind === "mention" ? trigger.hops : 0) + 1;
  }

  private async startAgent(
    agent: string,
    name: string,
    origin: Origin,
    where: Where,
  ): Promise<void> {
    const { context } = this.parts;
    if (!context.isMember(origin.userId)) return;
    const hops = this.hopsAfter(origin.turn);
    if (hops > maxHops && origin.turn !== null) {
      await this.stopChain(origin.turn, name, where);
      return;
    }
    const runtimeId = agentRuntimeFor(
      context.runtimes.summaries(origin.userId),
      origin.userId,
      agent,
      origin.turn?.runtimeId ?? null,
    );
    if (runtimeId === null) return;
    const chatId = randomUUID();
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
      hops,
    };
    await this.parts.queue(chatId, randomUUID(), origin.userId, trigger);
  }

  private async stopChain(
    turn: RunningTurn,
    name: string,
    where: Where,
  ): Promise<void> {
    const note = `I did not hand this to @${name}: ${String(maxHops)} agents in a row already passed it along. Mention it yourself to keep going.`;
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
