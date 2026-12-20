import type {
  AgentTarget,
  ClientMessage,
  Thread,
  ThreadPlace,
  ThreadView,
  TurnInput,
} from "@conotes/protocol";
import { randomUUID } from "node:crypto";
import { Mapping } from "prosemirror-transform";
import type { Step } from "prosemirror-transform";
import { now } from "../chats/chatBook";
import type { LivePage } from "../sync/livePage";
import type { Subscriber } from "../sync/livePages";
import { RequestError } from "../workspace/requestError";
import {
  anchorAt,
  canCommentAs,
  findAnchor,
  findText,
  mentionRange,
} from "@conotes/core";
import { turnRoleAt } from "../agents/agentContext";
import type { AgentContext, RunningTurn } from "../agents/agentContext";
import type { Range } from "@conotes/core";
import type { CommentAction } from "./commentTool";
import { readThreads, threadPageIds, writeThreads } from "./threadFiles";

type Of<T extends ClientMessage["type"]> = Extract<ClientMessage, { type: T }>;
type Comment = Thread["comments"][number];

export interface CommentToAgent {
  pageId: string;
  threadId: string;
  commentId: string;
  body: string;
  turnId: string;
}

export type CommentNoticed = (
  pageId: string,
  thread: Thread,
  comment: Comment,
  turn: RunningTurn | null,
  pagesOnly?: boolean,
) => Promise<void>;

export interface AgentInbox {
  chatFor: (
    listener: Subscriber,
    target: AgentTarget,
    thread: ThreadPlace,
    body: string,
  ) => Promise<string>;
  send: (
    listener: Subscriber,
    chatId: string,
    comment: CommentToAgent,
  ) => Promise<void>;
}

export class Comments {
  private queue: Promise<unknown> = Promise.resolve();
  private readonly ranges = new WeakMap<LivePage, Map<string, Range | null>>();

  constructor(
    private readonly context: AgentContext,
    private readonly inbox: AgentInbox,
    private readonly noticed: CommentNoticed,
  ) {}

  async listed(listener: Subscriber, pageId: string): Promise<void> {
    const threads = await readThreads(this.context.state, pageId);
    await this.context.pages.withPage(pageId, (page) => {
      listener.send({
        v: 1,
        type: "threads.listed",
        pageId,
        version: page.version,
        threads: threads.map((thread) => this.viewOf(page, thread)),
      });
      return Promise.resolve();
    });
  }

  async idle(): Promise<void> {
    await this.queue.catch(() => undefined);
  }

  mapThrough(page: LivePage, steps: readonly Step[]): void {
    const known = this.ranges.get(page);
    if (known === undefined) return;
    const mapping = new Mapping(steps.map((step) => step.getMap()));
    for (const [threadId, range] of known) {
      if (range === null) continue;
      const from = mapping.map(range.from, 1);
      const to = mapping.map(range.to, -1);
      known.set(threadId, from < to ? { from, to } : null);
    }
  }

  settled(page: LivePage): void {
    const anchors = new Map(
      [...(this.ranges.get(page) ?? [])].flatMap(([threadId, range]) =>
        range === null ? [] : [[threadId, anchorAt(page.doc, range)] as const],
      ),
    );
    if (anchors.size === 0) return;
    this.queue = this.queue
      .then(async () => {
        const threads = await readThreads(this.context.state, page.id);
        const stale = threads.filter((thread) => {
          const anchor = anchors.get(thread.id);
          if (anchor === undefined) return false;
          const changed =
            JSON.stringify(anchor) !== JSON.stringify(thread.anchor);
          thread.anchor = anchor;
          return changed;
        });
        if (stale.length > 0) {
          await writeThreads(this.context.state, page.id, threads);
        }
      })
      .catch((error: unknown) => {
        console.error("Could not keep comment anchors", error);
      });
  }

  async create(
    listener: Subscriber,
    message: Of<"comment.create">,
  ): Promise<void> {
    await this.add(listener, message, (threads, page, comment) => {
      if (threads.some((thread) => thread.id === message.threadId)) {
        throw new RequestError("bad-message", "That thread already exists");
      }
      const range = findAnchor(page.doc, message.anchor);
      this.known(page).set(message.threadId, range);
      const thread: Thread = {
        id: message.threadId,
        anchor: range === null ? message.anchor : anchorAt(page.doc, range),
        resolved: false,
        comments: [comment],
      };
      threads.push(thread);
      return thread;
    });
  }

  async reply(
    listener: Subscriber,
    message: Of<"comment.reply">,
  ): Promise<void> {
    await this.add(listener, message, (threads, _doc, comment) => {
      const thread = threads.find((item) => item.id === message.threadId);
      if (thread === undefined) {
        throw new RequestError("not-found", "No such thread");
      }
      thread.comments.push(comment);
      return thread;
    });
  }

  async resolve(
    listener: Subscriber,
    message: Of<"thread.resolve">,
  ): Promise<void> {
    await this.setResolved(message.pageId, message.threadId, message.resolved);
  }

  async list(turn: RunningTurn, path: string): Promise<Thread[]> {
    if (this.context.teamEdits) return this.context.teamEdits.list(path);
    const page = this.context.pageAt(path);
    if (!page || !turnRoleAt(this.context, turn, path))
      throw new RequestError("not-found", "No such page");
    const threads = await readThreads(this.context.state, page.pageId);
    for (const thread of threads)
      for (const comment of thread.comments) delete comment.sentTo;
    return threads;
  }

  async inputFor(
    pageId: string,
    threadId: string,
    commentId: string,
    request?: string,
  ): Promise<TurnInput | null> {
    if (this.context.teamEdits)
      return this.context.teamEdits.input(
        pageId,
        threadId,
        commentId,
        request ?? "",
      );
    const path = this.context.pathOf(pageId);
    const thread = (await readThreads(this.context.state, pageId)).find(
      (item) => item.id === threadId,
    );
    if (path === null || thread === undefined) return null;
    return {
      kind: "comment",
      page: { pageId, path },
      threadId,
      commentId,
      anchor: thread.anchor,
      comments: thread.comments.map((comment) => ({
        name: comment.author.name,
        agent: comment.author.kind === "agent",
        body: comment.body,
      })),
    };
  }

  async act(
    turn: RunningTurn,
    action: CommentAction,
    placed?: (pageId: string, threadId: string, commentId: string) => void,
  ): Promise<string> {
    if (this.context.teamEdits)
      return this.context.teamEdits.comment(turn, action);
    const author: Comment["author"] = {
      kind: "agent",
      agent: turn.agent.agent,
      onBehalfOf: turn.startedBy.userId,
      name: turn.agentName,
    };
    const comment = (body: string): Comment => ({
      id: randomUUID(),
      author,
      body,
      createdAt: now(),
    });
    if (action.kind === "open") {
      const page = this.context.pageAt(action.path);
      if (page === null) {
        throw new RequestError("not-found", `${action.path} is not a page`);
      }
      this.turnMayComment(turn, page.path);
      const threadId = randomUUID();
      const opened = comment(action.body);
      const thread = await this.change(page.pageId, (threads, live) => {
        const range = findText(live.doc, action.find);
        if (range === null) {
          throw new RequestError(
            "not-found",
            `find must match exactly one place in ${action.path}`,
          );
        }
        this.known(live).set(threadId, range);
        const created: Thread = {
          id: threadId,
          anchor: anchorAt(live.doc, range),
          resolved: false,
          comments: [opened],
        };
        threads.push(created);
        return Promise.resolve(created);
      });
      placed?.(page.pageId, threadId, opened.id);
      if (thread !== null) await this.tell(page.pageId, thread, opened, turn);
      return threadId;
    }
    const pageId = await this.pageOfThread(action.threadId);
    this.turnMayComment(turn, this.context.pathOf(pageId));
    if (action.kind === "resolve") {
      await this.setResolved(pageId, action.threadId, true);
      return action.threadId;
    }
    const reply = comment(action.body);
    const thread = await this.change(pageId, (threads) => {
      const found = threads.find((item) => item.id === action.threadId);
      found?.comments.push(reply);
      return Promise.resolve(found ?? null);
    });
    placed?.(pageId, action.threadId, reply.id);
    if (thread !== null) await this.tell(pageId, thread, reply, turn);
    return action.threadId;
  }

  async replyAs(
    turn: RunningTurn,
    threadId: string,
    body: string,
  ): Promise<void> {
    await this.act(turn, { kind: "reply", threadId, body });
  }

  async mentionThread(
    pageId: string,
    mentionId: string,
    author: Comment["author"],
    body: string,
  ): Promise<{ threadId: string; commentId: string } | null> {
    const comment: Comment = {
      id: randomUUID(),
      author,
      body,
      createdAt: now(),
    };
    const thread = await this.change(pageId, (threads, page) => {
      const range = mentionRange(page.doc, mentionId);
      if (range === null) return Promise.resolve(null);
      const around = threads.find((item) => {
        const at = item.resolved ? null : this.viewOf(page, item).range;
        return at != null && at.from <= range.from && range.to <= at.to;
      });
      if (around !== undefined) {
        around.comments.push(comment);
        return Promise.resolve(around);
      }
      const created: Thread = {
        id: randomUUID(),
        anchor: anchorAt(page.doc, range),
        resolved: false,
        comments: [comment],
      };
      this.known(page).set(created.id, range);
      threads.push(created);
      return Promise.resolve(created);
    });
    return thread === null
      ? null
      : { threadId: thread.id, commentId: comment.id };
  }

  private async pageOfThread(threadId: string): Promise<string> {
    for (const pageId of await threadPageIds(this.context.state)) {
      const threads = await readThreads(this.context.state, pageId);
      if (threads.some((thread) => thread.id === threadId)) return pageId;
    }
    throw new RequestError("not-found", "No such thread");
  }

  private turnMayComment(turn: RunningTurn, path: string | null): void {
    if (path === null || !canCommentAs(turnRoleAt(this.context, turn, path))) {
      throw new RequestError(
        "forbidden",
        "This agent cannot comment on that page",
      );
    }
  }

  private async add(
    listener: Subscriber,
    message: Of<"comment.create"> | Of<"comment.reply">,
    place: (threads: Thread[], page: LivePage, comment: Comment) => Thread,
  ): Promise<void> {
    const comment: Comment = {
      id: message.commentId,
      author: {
        kind: "person",
        userId: listener.userId,
        name: this.context.nameOf(listener.userId),
      },
      body: message.body,
      createdAt: now(),
    };
    if (this.context.teamEdits) {
      await this.context.teamEdits.post(message, comment, listener, this.inbox);
      return;
    }
    const sent: { to: NonNullable<Comment["sentTo"]> | null; fresh: boolean } =
      {
        to: null,
        fresh: true,
      };
    const thread = await this.change(message.pageId, async (threads, page) => {
      const known = threads.find((thread) =>
        thread.comments.some((item) => item.id === message.commentId),
      );
      if (known !== undefined) {
        const earlier = known.comments.find(
          (item) => item.id === message.commentId,
        );
        sent.to = earlier?.sentTo ?? null;
        sent.fresh = false;
        return known;
      }
      const placed = place(threads, page, comment);
      if (message.toAgent !== null) {
        const chatId = await this.inbox.chatFor(
          listener,
          message.toAgent,
          { pageId: message.pageId, threadId: message.threadId },
          message.body,
        );
        comment.sentTo = { chatId, turnId: randomUUID() };
        sent.to = comment.sentTo;
      }
      return placed;
    });
    if (sent.to !== null && message.toAgent !== null) {
      await this.inbox.send(listener, sent.to.chatId, {
        pageId: message.pageId,
        threadId: message.threadId,
        commentId: message.commentId,
        body: message.body,
        turnId: sent.to.turnId,
      });
    }
    if (thread !== null && sent.fresh) {
      await this.tell(
        message.pageId,
        thread,
        comment,
        null,
        listener.pagesOnly,
      );
    }
  }

  private async tell(...about: Parameters<CommentNoticed>): Promise<void> {
    await this.noticed(...about).catch((error: unknown) => {
      console.error("Could not tell people about a comment", error);
    });
  }

  private async setResolved(
    pageId: string,
    threadId: string,
    resolved: boolean,
  ): Promise<void> {
    await this.change(pageId, (threads) => {
      const thread = threads.find((item) => item.id === threadId);
      if (thread === undefined) {
        throw new RequestError("not-found", "No such thread");
      }
      thread.resolved = resolved;
      return Promise.resolve(thread);
    });
  }

  private change(
    pageId: string,
    work: (threads: Thread[], page: LivePage) => Promise<Thread | null>,
  ): Promise<Thread | null> {
    const result = this.queue.then(() =>
      this.context.pages.withPage(pageId, async (page) => {
        const threads = await readThreads(this.context.state, pageId);
        const before = JSON.stringify(threads);
        const thread = await work(threads, page);
        if (thread === null) return null;
        if (JSON.stringify(threads) !== before) {
          await writeThreads(this.context.state, pageId, threads);
        }
        const view = this.viewOf(page, thread);
        for (const tab of this.context.pages.subscribers(pageId)) {
          tab.send({
            v: 1,
            type: "thread.changed",
            pageId,
            version: page.version,
            thread: view,
          });
        }
        return structuredClone(thread);
      }),
    );
    this.queue = result.catch(() => undefined);
    return result;
  }

  private known(page: LivePage): Map<string, Range | null> {
    const existing = this.ranges.get(page);
    if (existing !== undefined) return existing;
    const created = new Map<string, Range | null>();
    this.ranges.set(page, created);
    return created;
  }

  private viewOf(page: LivePage, thread: Thread): ThreadView {
    const known = this.known(page);
    const range = known.get(thread.id) ?? findAnchor(page.doc, thread.anchor);
    known.set(thread.id, range);
    return { ...thread, range };
  }
}
