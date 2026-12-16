import type {
  AgentTarget,
  ClientMessage,
  CommentAction,
  Thread,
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
import { canComment } from "../agents/agentContext";
import type { AgentContext, RunningTurn } from "../agents/agentContext";
import { anchorAt, findAnchor, findText } from "../agents/docText";
import type { Range } from "../agents/docText";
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

export interface AgentInbox {
  check: (listener: Subscriber, target: AgentTarget) => void;
  send: (
    listener: Subscriber,
    target: AgentTarget,
    comment: CommentToAgent,
  ) => Promise<void>;
}

export class Comments {
  private queue: Promise<unknown> = Promise.resolve();
  private readonly ranges = new WeakMap<LivePage, Map<string, Range | null>>();

  constructor(
    private readonly context: AgentContext,
    private readonly inbox: AgentInbox,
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
    if (!canComment(this.context.roleOf(listener.userId))) {
      throw new RequestError("forbidden", "Viewers cannot comment");
    }
    await this.setResolved(message.pageId, message.threadId, message.resolved);
  }

  async inputFor(
    pageId: string,
    threadId: string,
    commentId: string,
  ): Promise<TurnInput | null> {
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

  async act(turn: RunningTurn, action: CommentAction): Promise<string> {
    if (!canComment(turn.role)) {
      throw new RequestError("forbidden", "A viewer's agent cannot comment");
    }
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
      const threadId = randomUUID();
      await this.change(page.pageId, (threads, live) => {
        const range = findText(live.doc, action.find);
        if (range === null) {
          throw new RequestError(
            "not-found",
            `find must match exactly one place in ${action.path}`,
          );
        }
        this.known(live).set(threadId, range);
        const thread: Thread = {
          id: threadId,
          anchor: anchorAt(live.doc, range),
          resolved: false,
          comments: [comment(action.body)],
        };
        threads.push(thread);
        return Promise.resolve(thread);
      });
      return threadId;
    }
    const pageId = await this.pageOfThread(action.threadId);
    if (action.kind === "resolve") {
      await this.setResolved(pageId, action.threadId, true);
      return action.threadId;
    }
    await this.change(pageId, (threads) => {
      const thread = threads.find((item) => item.id === action.threadId);
      thread?.comments.push(comment(action.body));
      return Promise.resolve(thread ?? null);
    });
    return action.threadId;
  }

  private async pageOfThread(threadId: string): Promise<string> {
    for (const pageId of await threadPageIds(this.context.state)) {
      const threads = await readThreads(this.context.state, pageId);
      if (threads.some((thread) => thread.id === threadId)) return pageId;
    }
    throw new RequestError("not-found", "No such thread");
  }

  private mayComment(userId: string, toAgent: AgentTarget | null): void {
    const role = this.context.roleOf(userId);
    if (!canComment(role)) {
      throw new RequestError("forbidden", "Viewers cannot comment");
    }
    if (toAgent !== null && !this.context.isMember(userId)) {
      throw new RequestError("forbidden", "Guests cannot ask an agent");
    }
  }

  private async add(
    listener: Subscriber,
    message: Of<"comment.create"> | Of<"comment.reply">,
    place: (threads: Thread[], page: LivePage, comment: Comment) => Thread,
  ): Promise<void> {
    this.mayComment(listener.userId, message.toAgent);
    if (message.toAgent !== null) this.inbox.check(listener, message.toAgent);
    const turnId = randomUUID();
    const comment: Comment = {
      id: message.commentId,
      author: {
        kind: "person",
        userId: listener.userId,
        name: this.context.nameOf(listener.userId),
      },
      body: message.body,
      createdAt: now(),
      ...(message.toAgent === null
        ? {}
        : { sentTo: { chatId: message.toAgent.chatId, turnId } }),
    };
    const sent: { turnId: string | null } = {
      turnId: message.toAgent === null ? null : turnId,
    };
    await this.change(message.pageId, (threads, page) => {
      const known = threads.find((thread) =>
        thread.comments.some((item) => item.id === message.commentId),
      );
      if (known === undefined) {
        return Promise.resolve(place(threads, page, comment));
      }
      const earlier = known.comments.find(
        (item) => item.id === message.commentId,
      );
      sent.turnId = earlier?.sentTo?.turnId ?? null;
      return Promise.resolve(known);
    });
    if (sent.turnId === null || message.toAgent === null) return;
    await this.inbox.send(listener, message.toAgent, {
      pageId: message.pageId,
      threadId: message.threadId,
      commentId: message.commentId,
      body: message.body,
      turnId: sent.turnId,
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
  ): Promise<void> {
    const result = this.queue.then(() =>
      this.context.pages.withPage(pageId, async (page) => {
        const threads = await readThreads(this.context.state, pageId);
        const before = JSON.stringify(threads);
        const thread = await work(threads, page);
        if (thread === null) return;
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
