import type {
  AgentTarget,
  ClientMessage,
  RuntimeToServerMessage,
} from "@conotes/protocol";
import type { Step } from "prosemirror-transform";
import { ChatBook, now, untitledChat } from "../chats/chatBook";
import { Comments } from "../comments/comments";
import type { CommentToAgent } from "../comments/comments";
import type { Author, LivePage } from "../sync/livePage";
import type { Subscriber } from "../sync/livePages";
import { RequestError } from "../workspace/requestError";
import { canEdit, noteWritingStep } from "./agentContext";
import type { AgentContext, RunningTurn } from "./agentContext";
import { AgentWrites } from "./agentWrites";
import { LongEdits } from "./longEdits";
import { Runtimes } from "./runtimes";
import type { Person, RuntimeLink, RuntimeRecord } from "./runtimes";
import { TurnChanges } from "./turnChanges";
import { answerTurn } from "./turnAnswers";
import { snapshotBeforeTurn } from "./turnHistory";
import { Turns } from "./turns";
import { TurnUndo } from "./undoTurn";

type Of<T extends ClientMessage["type"]> = Extract<ClientMessage, { type: T }>;
type FromRuntime<T extends RuntimeToServerMessage["type"]> = Extract<
  RuntimeToServerMessage,
  { type: T }
>;
type TurnMessage = Extract<RuntimeToServerMessage, { turnId: string }>;

export type AgentRequest = Extract<
  ClientMessage,
  {
    type:
      | `chat.${string}`
      | "edit.moveToChat"
      | "permission.answer"
      | "question.answer"
      | "comment.create"
      | "comment.reply"
      | "thread.resolve"
      | "runtime.configure";
  }
>;

export interface RuntimeConnection {
  receive: (message: RuntimeToServerMessage) => Promise<void>;
  detach: () => Promise<void>;
}

const agentRequestTypes = new Set<string>([
  "edit.moveToChat",
  "permission.answer",
  "question.answer",
  "comment.create",
  "comment.reply",
  "thread.resolve",
  "runtime.configure",
]);

export function isAgentRequest(
  message: ClientMessage,
): message is AgentRequest {
  return (
    message.type.startsWith("chat.") || agentRequestTypes.has(message.type)
  );
}

export class AgentWork {
  readonly runtimes: Runtimes;
  private readonly changes = new TurnChanges();
  private readonly writes: AgentWrites;
  private readonly longEdits: LongEdits;
  private readonly turns: Turns;
  private readonly undo: TurnUndo;
  private readonly comments: Comments;

  private readonly context: AgentContext;
  private readonly chats: ChatBook;

  constructor(base: Omit<AgentContext, "chats" | "runtimes">) {
    this.chats = new ChatBook(base.folder, (userId) =>
      [...base.tabs()].filter((tab) => tab.userId === userId),
    );
    this.runtimes = new Runtimes(
      (userId, message) => {
        for (const tab of base.tabs()) {
          if (tab.userId === userId) tab.send(message);
        }
      },
      (runtimeId) => this.turns.onRuntime(runtimeId).length,
    );
    const context = { ...base, chats: this.chats, runtimes: this.runtimes };
    this.context = context;
    this.writes = new AgentWrites(context, this.changes);
    this.longEdits = new LongEdits(context, this.writes);
    this.comments = new Comments(context, {
      check: (listener, target) => {
        this.checkTarget(listener, target);
      },
      send: (listener, target, comment) =>
        this.commentToAgent(listener, target, comment),
    });
    this.turns = new Turns(context, this.longEdits, this.changes, (trigger) =>
      trigger.kind === "comment"
        ? this.comments.inputFor(
            trigger.pageId,
            trigger.threadId,
            trigger.commentId,
          )
        : Promise.resolve(
            trigger.kind === "message"
              ? {
                  kind: "message",
                  text: trigger.text,
                  page: this.pageRef(trigger.context?.pageId ?? null),
                  selection: trigger.context?.selection ?? null,
                }
              : trigger,
          ),
    );
    this.undo = new TurnUndo(context);
  }

  async load(): Promise<void> {
    await this.chats.load();
    await this.turns.recover();
  }

  joined(listener: Subscriber): void {
    listener.send({
      v: 1,
      type: "runtimes.listed",
      runtimes: this.runtimes.summaries(listener.userId),
    });
    listener.send({
      v: 1,
      type: "chats.listed",
      chats: this.chats.summaries(listener.userId),
    });
  }

  async subscribed(listener: Subscriber, pageId: string): Promise<void> {
    await this.comments.listed(listener, pageId);
    const presence = this.context.presence.of(pageId);
    if (presence !== null) listener.send(presence);
    this.longEdits.subscribed(listener, pageId);
  }

  left(listener: Subscriber): void {
    this.chats.left(listener);
  }

  settled(page: LivePage): void {
    this.comments.settled(page);
  }

  idle(): Promise<void> {
    return this.comments.idle();
  }

  applied(
    page: LivePage,
    steps: readonly Step[],
    before: LivePage["doc"],
    author: Author,
  ): void {
    this.longEdits.mapThrough(page.id, steps);
    this.comments.mapThrough(page, steps);
    if (author.turnId === undefined) return;
    const running = this.turns.running.get(author.turnId);
    if (running !== undefined && !running.touched.has(page.id)) {
      running.touched.add(page.id);
      snapshotBeforeTurn(this.context, running, page, before, steps.length);
    }
    this.changes.pageChanged(
      author.turnId,
      author.editId ?? null,
      { pageId: page.id, path: page.path },
      before,
      page.doc,
    );
  }

  attach(owner: Person, link: RuntimeLink): RuntimeConnection {
    let record: RuntimeRecord | null = null;
    let queue: Promise<unknown> = Promise.resolve();
    const inOrder = (work: () => Promise<void>): Promise<void> => {
      const result = queue.then(work);
      queue = result.catch(() => undefined);
      return result;
    };
    return {
      receive: (message) =>
        inOrder(async () => {
          if (message.type !== "runtime.hello") {
            if (record !== null) await this.fromRuntime(record, message);
            return;
          }
          record = this.runtimes.hello(
            message.runtimeId,
            owner,
            link,
            message.status,
          );
          if (record === null) {
            console.error(
              `Refused a computer claiming ${message.runtimeId}, which someone else owns`,
            );
            return;
          }
          await this.turns.kick();
        }),
      detach: () =>
        inOrder(async () => {
          if (record === null) return;
          this.runtimes.disconnect(record, link);
          await this.turns.disconnected(record.id);
        }),
    };
  }

  async handle(listener: Subscriber, message: AgentRequest): Promise<void> {
    switch (message.type) {
      case "chat.create":
        await this.createChat(
          listener,
          message.chatId,
          message.agent,
          message.title,
        );
        return;
      case "chat.open":
        await this.chats.open(listener, message.chatId);
        return;
      case "chat.close":
        this.chats.close(listener, message.chatId);
        return;
      case "chat.send":
        this.chats.ownedBy(message.chatId, listener.userId);
        this.mayStartTurns(listener.userId);
        await this.turns.queue(
          message.chatId,
          message.turnId,
          listener.userId,
          {
            kind: "message",
            text: message.text,
            context: message.context,
          },
        );
        return;
      case "chat.cancel":
        this.chats.ownedBy(message.chatId, listener.userId);
        await this.turns.cancel(message.chatId, message.turnId);
        return;
      case "chat.rename":
        this.chats.ownedBy(message.chatId, listener.userId);
        await this.chats.append(message.chatId, {
          type: "chat.renamed",
          at: now(),
          title: message.title,
        });
        return;
      case "chat.setAgent":
        this.chats.ownedBy(message.chatId, listener.userId);
        this.runtimes.mayUse(listener.userId, message.agent.runtimeId);
        await this.chats.append(message.chatId, {
          type: "chat.agentChosen",
          at: now(),
          agent: message.agent,
        });
        return;
      case "chat.delete":
        this.chats.ownedBy(message.chatId, listener.userId);
        await this.turns.drop(message.chatId);
        await this.chats.remove(message.chatId);
        return;
      case "chat.undo":
      case "edit.moveToChat":
        await this.undo.undo(listener, {
          chatId: message.chatId,
          turnId: message.turnId,
          editId: message.editId,
          request: message.type,
        });
        return;
      case "permission.answer":
      case "question.answer":
        await answerTurn(
          this.context,
          this.turns.of(message.chatId, message.turnId),
          listener,
          message,
        );
        return;
      case "comment.create":
        await this.comments.create(listener, message);
        return;
      case "comment.reply":
        await this.comments.reply(listener, message);
        return;
      case "thread.resolve":
        await this.comments.resolve(listener, message);
        return;
      case "runtime.configure":
        this.runtimes.configure(
          listener.userId,
          message.runtimeId,
          message.change,
        );
        return;
    }
  }

  close(): void {
    for (const turn of this.turns.running.values()) {
      if (turn.stopTimer !== null) clearTimeout(turn.stopTimer);
    }
  }

  private async fromRuntime(
    record: RuntimeRecord,
    message: RuntimeToServerMessage,
  ): Promise<void> {
    switch (message.type) {
      case "runtime.hello":
      case "mirror.since":
        return;
      case "runtime.status":
        this.runtimes.update(record, message.status);
        await this.turns.kick();
        return;
      case "file.changed": {
        const by = message.by;
        const writer =
          by === undefined ? null : this.turns.of(by.chatId, by.turnId);
        await this.writes.fileChanged(
          this.turns.onRuntime(record.id),
          writer?.runtimeId === record.id ? writer : null,
          message,
        );
        return;
      }
      case "file.moved":
      case "file.removed":
        await this.context.rescan();
        return;
      case "session.ready":
      case "turn.event":
      case "turn.ended":
      case "edit.target":
      case "edit.start":
      case "edit.chunk":
      case "edit.end":
      case "comment.act": {
        const turn = this.turns.of(message.chatId, message.turnId);
        if (turn?.runtimeId !== record.id) return;
        await this.forTurn(turn, message);
      }
    }
  }

  private async forTurn(
    turn: RunningTurn,
    message: TurnMessage,
  ): Promise<void> {
    switch (message.type) {
      case "session.ready":
        await this.chats.append(turn.chatId, {
          type: "session.started",
          turnId: turn.turnId,
          at: now(),
          runtimeId: turn.runtimeId,
          agent: turn.agent.agent,
          sessionId: message.sessionId,
          resumed: message.resumed,
        });
        return;
      case "turn.event":
        for (const path of noteWritingStep(turn, message.event)) {
          await this.writes.hold(turn, path);
        }
        if (message.event.type === "text.delta") {
          await this.chats.live(turn.chatId, {
            ...message.event,
            turnId: turn.turnId,
            at: now(),
          });
        } else {
          await this.chats.append(turn.chatId, {
            ...message.event,
            turnId: turn.turnId,
            at: now(),
          });
        }
        return;
      case "turn.ended":
        await this.turns.end(turn, message.result);
        return;
      case "edit.target":
        await this.writes.target(turn, message);
        return;
      case "edit.start":
        await this.longEdits.start(turn, message);
        return;
      case "edit.chunk":
        await this.longEdits.chunk(turn, message);
        return;
      case "edit.end":
        await this.longEdits.end(turn, message.editId);
        return;
      case "comment.act":
        await this.commentAct(turn, message);
        return;
    }
  }

  private async commentAct(
    turn: RunningTurn,
    message: FromRuntime<"comment.act">,
  ): Promise<void> {
    const result = await this.comments.act(turn, message.action).then(
      (threadId) => ({ kind: "done" as const, threadId }),
      (error: unknown) => ({
        kind: "refused" as const,
        error:
          error instanceof RequestError ? error.message : "Could not comment",
      }),
    );
    this.runtimes.send(turn.runtimeId, {
      v: 1,
      type: "comment.acted",
      chatId: turn.chatId,
      turnId: turn.turnId,
      requestId: message.requestId,
      result,
    });
  }

  private async createChat(
    listener: Subscriber,
    chatId: string,
    agent: Of<"chat.create">["agent"],
    title: string | undefined,
  ): Promise<void> {
    this.mayStartTurns(listener.userId);
    const existing = this.chats.state(chatId);
    if (existing !== null) {
      this.chats.ownedBy(chatId, listener.userId);
      return;
    }
    this.runtimes.mayUse(listener.userId, agent.runtimeId);
    await this.chats.create(
      chatId,
      {
        type: "chat.created",
        at: now(),
        title: title ?? untitledChat,
        owner: listener.userId,
        agent,
      },
      title !== undefined,
    );
  }

  private checkTarget(listener: Subscriber, target: AgentTarget): void {
    this.mayStartTurns(listener.userId);
    if (target.kind === "chat" || this.chats.state(target.chatId) !== null) {
      this.chats.ownedBy(target.chatId, listener.userId);
    } else {
      this.runtimes.mayUse(listener.userId, target.agent.runtimeId);
    }
  }

  private async commentToAgent(
    listener: Subscriber,
    target: AgentTarget,
    comment: CommentToAgent,
  ): Promise<void> {
    if (target.kind === "new") {
      const title = (comment.body.split("\n")[0] ?? "").trim().slice(0, 80);
      await this.createChat(
        listener,
        target.chatId,
        target.agent,
        title || undefined,
      );
    }
    await this.turns.queue(target.chatId, comment.turnId, listener.userId, {
      kind: "comment",
      pageId: comment.pageId,
      threadId: comment.threadId,
      commentId: comment.commentId,
      text: comment.body,
    });
  }

  private mayStartTurns(userId: string): void {
    if (!canEdit(this.context.roleOf(userId))) {
      throw new RequestError("forbidden", "Guests cannot use agents");
    }
  }

  private pageRef(
    pageId: string | null,
  ): { pageId: string; path: string } | null {
    const path = pageId === null ? null : this.context.pathOf(pageId);
    return pageId === null || path === null ? null : { pageId, path };
  }
}
