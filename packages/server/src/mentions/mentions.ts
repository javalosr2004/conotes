import { randomUUID } from "node:crypto";
import {
  chatTitleFrom,
  mentionsInDoc,
  mentionsInText,
  newMentions,
  plainMentions,
} from "@conotes/core";
import type { Mention } from "@conotes/core";
import type { Thread, TurnTrigger } from "@conotes/protocol";
import type { Step } from "prosemirror-transform";
import { RateLimit } from "../accounts/rateLimit";
import { now, untitledChat } from "../chats/chatBook";
import type { AgentContext, RunningTurn } from "../agents/agentContext";
import type { Inbox } from "../inbox/inbox";
import type { Author, LivePage } from "../sync/livePage";
import { agentRuntimeFor } from "./agentRuntime";
import { handedTooFar, handoffsAllowed, hopsAfter } from "./handoffs";

type Comment = Thread["comments"][number];
type MentionTrigger = Extract<TurnTrigger, { kind: "mention" }>;

const pageMentionCooldownMs = 60_000;
const mentionTurnsPerPerson = 10;
const mentionTurnsWindowMs = 10 * 60_000;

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

interface LastStart {
  chatId: string;
  turnId: string;
  at: number;
}

export class Mentions {
  private readonly lastOnPage = new Map<string, LastStart>();
  private readonly toldOnPage = new Map<string, number>();
  private readonly perPerson = new RateLimit(
    mentionTurnsPerPerson,
    mentionTurnsWindowMs,
  );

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
        if (!this.newlyTold(`${pageId}:${mention.target.id}:${origin.userId}`))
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

  private newlyTold(key: string): boolean {
    const now = Date.now();
    for (const [known, at] of this.toldOnPage) {
      if (now - at >= pageMentionCooldownMs) this.toldOnPage.delete(known);
    }
    if (this.toldOnPage.has(key)) return false;
    this.toldOnPage.set(key, now);
    return true;
  }

  private busyOnPage(key: string): boolean {
    const last = this.lastOnPage.get(key);
    if (last === undefined) return false;
    const turn = this.parts.context.chats.liveTurn(last.chatId, last.turnId);
    if (turn !== null && turn.endedAt === null) return true;
    const settled = turn?.endedAt == null ? last.at : Date.parse(turn.endedAt);
    if (Date.now() - settled < pageMentionCooldownMs) return true;
    this.lastOnPage.delete(key);
    return false;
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
    const hops = origin.turn === null ? 0 : hopsAfter(context, origin.turn);
    const handoffs = handoffsAllowed(context, runtimeId);
    if (origin.turn !== null && hops > handoffs) {
      await this.stopChain(origin.turn, name, handoffs, where);
      return;
    }
    const key =
      where.threadId === null
        ? `${where.pageId}:${agent}:${origin.userId}`
        : null;
    if (key !== null && this.busyOnPage(key)) return;
    if (!this.perPerson.allow(origin.userId)) return;
    const chatId = randomUUID();
    const turnId = randomUUID();
    if (key !== null)
      this.lastOnPage.set(key, { chatId, turnId, at: Date.now() });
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
    await this.parts.queue(chatId, turnId, origin.userId, trigger);
  }

  private async stopChain(
    turn: RunningTurn,
    name: string,
    handoffs: number,
    where: Where,
  ): Promise<void> {
    const note = `I did not hand this to @${name}: ${handedTooFar(handoffs)}. Mention it yourself to keep going.`;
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
