import type { ServerMessage } from "@conotes/protocol";
import type { ChatState, Mention } from "@conotes/core";
import { randomUUID } from "node:crypto";
import { mentionsInDoc, readPage } from "@conotes/core";
import type {
  ClientMessage,
  RuntimeToServerMessage,
  ServerToRuntimeMessage,
  Thread,
  TurnInput,
} from "@conotes/protocol";
import type { AgentInbox } from "../comments/comments";
import type { CommentAction } from "../comments/commentTool";
import type { Mentions } from "../mentions/mentions";
import type { Subscriber } from "../sync/livePages";
import { RequestError } from "../workspace/requestError";
import type { RunningTurn } from "./agentContext";

type Edit = Extract<RuntimeToServerMessage, { type: "pageEdit.send" }>["edit"];
type Answer = Extract<ServerToRuntimeMessage, { type: "pageEdit.result" }>;
type Post = Extract<
  ClientMessage,
  { type: "comment.create" | "comment.reply" }
>;
type Comment = Thread["comments"][number];
type Same = (a: Mention, b: Mention) => boolean;
const sameAgent: Same = (a, b) => a.target.id === b.target.id;
const sameText: Same = (a, b) => sameAgent(a, b) && a.context === b.context;

function agentMentions(text: string): Mention[] {
  return mentionsInDoc(readPage(text).markdown.doc).filter(
    (mention) => mention.target.kind === "agent",
  );
}

export function addedAgentMentions(before: string, after: string): Mention[] {
  const old = agentMentions(before);
  return [sameText, sameAgent].reduce(
    (left, same) =>
      left.filter((mention) => {
        const index = old.findIndex((prior) => same(prior, mention));
        if (index >= 0) old.splice(index, 1);
        return index < 0;
      }),
    agentMentions(after),
  );
}

function refused(): never {
  throw new RequestError("forbidden", "Could not update the team thread");
}

export abstract class TeamThreads {
  mentions?: Mentions;
  readonly sent = new Map<string, NonNullable<Comment["sentTo"]>>();
  private readonly posted = new Set<string>();
  restore(state: ChatState): void {
    for (const { trigger, turnId } of state.turns) {
      if (trigger.kind === "comment")
        this.sent.set(trigger.commentId, { chatId: state.chatId, turnId });
      if (
        (trigger.kind === "comment" || trigger.kind === "mention") &&
        trigger.commentId
      )
        this.posted.add(trigger.commentId);
    }
  }
  decorate(message: ServerMessage): void {
    const threads =
      message.type === "thread.changed"
        ? [message.thread]
        : message.type === "threads.listed"
          ? message.threads
          : [];
    for (const thread of threads)
      for (const comment of thread.comments) {
        const sent = this.sent.get(comment.id);
        if (sent) comment.sentTo = sent;
      }
  }
  protected abstract exchange(
    label: string,
    edit: Edit,
  ): Promise<Answer | null>;
  protected abstract labelFor(turn: RunningTurn): Promise<string | null>;
  async post(
    message: Post,
    comment: Comment,
    listener: Subscriber,
    inbox: AgentInbox,
  ): Promise<void> {
    const { pageId, threadId, commentId, body, toAgent } = message;
    if (this.posted.has(commentId)) return;
    this.posted.add(commentId);
    try {
      if (toAgent) {
        const chatId = await inbox.chatFor(
          listener,
          toAgent,
          { pageId, threadId },
          body,
        );
        const turnId = randomUUID();
        comment.sentTo = { chatId, turnId };
        this.sent.set(commentId, comment.sentTo);
      }
      const result = await this.exchange(randomUUID(), {
        kind: "post",
        message: { ...message, toAgent: null },
      });
      if (result?.outcome !== "applied") refused();
      if (comment.sentTo)
        await inbox.send(listener, comment.sentTo.chatId, {
          pageId,
          threadId,
          commentId,
          body,
          turnId: comment.sentTo.turnId,
        });
      await this.mentions?.localComment(
        { pageId, threadId, commentId, text: body },
        listener.userId,
        null,
        comment,
      );
    } catch (error) {
      this.sent.delete(commentId);
      this.posted.delete(commentId);
      throw error;
    }
  }

  async list(path: string): Promise<Thread[]> {
    const result = await this.exchange(randomUUID(), { kind: "list", path });
    if (result?.outcome !== "applied" || result.listing?.path !== path)
      return refused();
    return result.listing.threads;
  }
  async input(
    pageId: string,
    threadId: string,
    commentId: string,
    localRequest: string,
  ): Promise<TurnInput | null> {
    const result = await this.exchange(randomUUID(), {
      kind: "threads",
      pageId,
    });
    const listing = result?.listing;
    const thread = listing?.threads.find((t) => t.id === threadId);
    if (
      result?.outcome !== "applied" ||
      !listing ||
      !thread?.comments.some((c) => c.id === commentId)
    )
      return null;
    return {
      kind: "comment",
      localRequest,
      page: { pageId, path: listing.path },
      threadId,
      commentId,
      anchor: thread.anchor,
      comments: thread.comments.map(({ author, body }) => ({
        name: author.name,
        agent: author.kind === "agent",
        body,
      })),
    };
  }

  async comment(turn: RunningTurn, action: CommentAction): Promise<string> {
    const label = await this.labelFor(turn);
    if (!label) return refused();
    const result = await this.exchange(
      label,
      action.kind === "open" ? { ...action, kind: "anchor" } : action,
    );
    if (result?.outcome !== "applied") return refused();
    if (action.kind === "resolve") return action.threadId;
    const where = result.location;
    if (!where) return refused();
    await this.mentions
      ?.localComment(
        { ...where, text: action.body },
        turn.startedBy.userId,
        turn,
      )
      .catch((error: unknown) => {
        console.error("Could not hand off the comment", error);
      });
    return where.threadId;
  }

  async place(
    turn: RunningTurn | null,
    pageId: string,
    mentionId: string,
    body: string,
  ): Promise<NonNullable<Answer["location"]> | null> {
    const label = turn ? await this.labelFor(turn) : randomUUID();
    if (!label) return null;
    const result = await this.exchange(label, {
      kind: "place",
      pageId,
      mentionId,
      body,
      person: !turn,
    });
    return result?.outcome === "applied" && result.location?.pageId === pageId
      ? result.location
      : null;
  }

  protected async handoffs(
    turn: RunningTurn,
    text: string,
    before: string | null,
    marks: NonNullable<Answer["marks"]>,
  ): Promise<void> {
    const fresh = addedAgentMentions(before ?? "", text);
    const seen = new Set<string>();
    for (const mark of marks) {
      const mention = fresh.find((m) => m.target.id === mark.agent);
      if (!mention || seen.has(mark.agent)) continue;
      seen.add(mark.agent);
      await this.mentions?.handoff(turn, mark.pageId, [
        { ...mention, id: mark.id },
      ]);
    }
  }
}
