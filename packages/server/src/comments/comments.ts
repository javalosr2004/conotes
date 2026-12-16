import type {
  AgentTarget,
  ClientMessage,
  CommentAction,
  Thread,
  ThreadView,
  TurnInput,
} from "@conotes/protocol";
import { randomUUID } from "node:crypto";
import type { Node } from "prosemirror-model";
import { now } from "../chats/chatBook";
import type { Subscriber } from "../sync/livePages";
import { RequestError } from "../workspace/requestError";
import { canComment } from "../agents/agentContext";
import type { AgentContext, RunningTurn } from "../agents/agentContext";
import { anchorAt, findAnchor, findText } from "../agents/docText";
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

function viewOf(thread: Thread, doc: Node | null): ThreadView {
  return {
    ...thread,
    range: doc === null ? null : findAnchor(doc, thread.anchor),
  };
}

export class Comments {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly context: AgentContext,
    private readonly inbox: AgentInbox,
  ) {}

  async listed(listener: Subscriber, pageId: string): Promise<void> {
    const threads = await readThreads(this.context.folder, pageId);
    const doc = this.context.pages.liveDoc(pageId);
    listener.send({
      v: 1,
      type: "threads.listed",
      pageId,
      version: this.context.pages.liveVersion(pageId) ?? 0,
      threads: threads.map((thread) => viewOf(thread, doc)),
    });
  }

  async create(
    listener: Subscriber,
    message: Of<"comment.create">,
  ): Promise<void> {
    await this.add(listener, message, (threads, doc, comment) => {
      if (threads.some((thread) => thread.id === message.threadId)) {
        throw new RequestError("bad-message", "That thread already exists");
      }
      const range = findAnchor(doc, message.anchor);
      const thread: Thread = {
        id: message.threadId,
        anchor: range === null ? message.anchor : anchorAt(doc, range),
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
    const thread = (await readThreads(this.context.folder, pageId)).find(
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
      await this.change(page.pageId, (threads, doc) => {
        const range = findText(doc, action.find);
        if (range === null) {
          throw new RequestError(
            "not-found",
            `find must match exactly one place in ${action.path}`,
          );
        }
        const thread: Thread = {
          id: threadId,
          anchor: anchorAt(doc, range),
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
    for (const pageId of await threadPageIds(this.context.folder)) {
      const threads = await readThreads(this.context.folder, pageId);
      if (threads.some((thread) => thread.id === threadId)) return pageId;
    }
    throw new RequestError("not-found", "No such thread");
  }

  private mayComment(userId: string, toAgent: AgentTarget | null): void {
    const role = this.context.roleOf(userId);
    if (!canComment(role)) {
      throw new RequestError("forbidden", "Viewers cannot comment");
    }
    if (toAgent !== null && role === "commenter") {
      throw new RequestError("forbidden", "Guests cannot ask an agent");
    }
  }

  private async add(
    listener: Subscriber,
    message: Of<"comment.create"> | Of<"comment.reply">,
    place: (threads: Thread[], doc: Node, comment: Comment) => Thread,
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
    const outcome = { added: false };
    await this.change(message.pageId, (threads, doc) => {
      const known = threads.find((thread) =>
        thread.comments.some((item) => item.id === message.commentId),
      );
      if (known !== undefined) return Promise.resolve(known);
      outcome.added = true;
      return Promise.resolve(place(threads, doc, comment));
    });
    if (!outcome.added || message.toAgent === null) return;
    await this.inbox.send(listener, message.toAgent, {
      pageId: message.pageId,
      threadId: message.threadId,
      commentId: message.commentId,
      body: message.body,
      turnId,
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
    work: (threads: Thread[], doc: Node) => Promise<Thread | null>,
  ): Promise<void> {
    const result = this.queue.then(() =>
      this.context.pages.withPage(pageId, async (page) => {
        const threads = await readThreads(this.context.folder, pageId);
        const before = JSON.stringify(threads);
        const thread = await work(threads, page.doc);
        if (thread === null) return;
        if (JSON.stringify(threads) !== before) {
          await writeThreads(this.context.folder, pageId, threads);
        }
        const view = viewOf(thread, page.doc);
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
}
