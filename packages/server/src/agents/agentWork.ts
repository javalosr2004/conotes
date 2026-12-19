import { chatTitleFrom } from "@conotes/core";
import type { ClientMessage } from "@conotes/protocol";
import type { Step } from "prosemirror-transform";
import { ChatBook, now, untitledChat } from "../chats/chatBook";
import { Comments } from "../comments/comments";
import { commentTool } from "../comments/commentTool";
import type { MirrorFeed, MirrorOwner } from "../mirror/mirrorFeed";
import type { Author, LivePage } from "../sync/livePage";
import type { Subscriber } from "../sync/livePages";
import { RequestError } from "../workspace/requestError";
import { mirrorWriteRole } from "./agentContext";
import type { AgentContext, Role } from "./agentContext";
import { AgentWrites } from "./agentWrites";
import { LongEdits } from "./longEdits";
import { PersonMirrors } from "./personMirrors";
import { RuntimeInbox } from "./runtimeInbox";
import type { RuntimeConnection } from "./runtimeInbox";
import { Runtimes } from "./runtimes";
import type { PairedComputer, Person, RuntimeLink } from "./runtimes";
import { TurnChanges } from "./turnChanges";
import { answerTurn } from "./turnAnswers";
import { snapshotBeforeTurn } from "./turnHistory";
import { Turns } from "./turns";
import { TurnUndo } from "./undoTurn";
import { turnInputOf } from "./turnInput";
import { Inbox } from "../inbox/inbox";
import { Mentions } from "../mentions/mentions";
import { ThreadChats } from "../mentions/threadChats";
import { PlacesRelay } from "./placesRelay";
import type { Clock } from "../jobs/clock";
import { isJobRequest, Jobs } from "../jobs/jobs";
import { jobTools } from "../jobs/jobTools";
import { pluginTools } from "../plugins/pluginTools";

type Of<T extends ClientMessage["type"]> = Extract<ClientMessage, { type: T }>;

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
      | "mention.send"
      | "runtime.configure"
      | "agent.signIn"
      | "agent.signInSecret"
      | "agent.signInCancel"
      | "places.show"
      | "seen.mark"
      | `job.${string}`;
  }
>;

const agentRequestTypes = new Set<string>([
  "edit.moveToChat",
  "permission.answer",
  "question.answer",
  "comment.create",
  "comment.reply",
  "thread.resolve",
  "mention.send",
  "runtime.configure",
  "agent.signIn",
  "agent.signInSecret",
  "agent.signInCancel",
  "places.show",
  "seen.mark",
]);

export function isAgentRequest(
  message: ClientMessage,
): message is AgentRequest {
  return (
    message.type.startsWith("chat.") ||
    isJobRequest(message) ||
    agentRequestTypes.has(message.type)
  );
}

export class AgentWork {
  readonly runtimes: Runtimes;
  private readonly places: PlacesRelay;
  private readonly changes = new TurnChanges();
  private readonly writes: AgentWrites;
  private readonly longEdits: LongEdits;
  private readonly turns: Turns;
  private readonly undo: TurnUndo;
  private readonly comments: Comments;
  private readonly inbox: RuntimeInbox;
  readonly jobs: Jobs;
  private readonly inboxes: Inbox;
  readonly mentions: Mentions;

  private readonly context: AgentContext;
  private readonly chats: ChatBook;
  private readonly threadChats: ThreadChats;
  private readonly feed: MirrorFeed;
  private readonly people: PersonMirrors;

  constructor(
    base: Omit<AgentContext, "chats" | "runtimes">,
    jobOptions: { clock: Clock; workspaceId: string },
  ) {
    this.feed = base.mirrors.feed;
    this.chats = new ChatBook(
      base.state,
      (userId) => [...base.tabs()].filter((tab) => tab.userId === userId),
      (owner) => {
        this.inboxes.changed(owner);
      },
    );
    this.threadChats = new ThreadChats(this.chats);
    this.runtimes = new Runtimes(
      base.tabs,
      base.isMember,
      (runtimeId) => this.turns.onRuntime(runtimeId).length,
    );
    this.places = new PlacesRelay(this.runtimes);
    const context = { ...base, chats: this.chats, runtimes: this.runtimes };
    this.context = context;
    this.writes = new AgentWrites(context, this.changes);
    this.longEdits = new LongEdits(context, this.writes);
    this.comments = new Comments(
      context,
      {
        chatFor: (listener, target, thread, body) => {
          this.mayStartTurns(listener.userId);
          this.runtimes.mayUse(listener.userId, target.agent.runtimeId);
          return this.threadChats.open(
            thread,
            listener.userId,
            target.agent,
            chatTitleFrom(body) ?? untitledChat,
          );
        },
        send: (listener, chatId, comment) =>
          this.turns.queue(chatId, comment.turnId, listener.userId, {
            kind: "comment",
            pageId: comment.pageId,
            threadId: comment.threadId,
            commentId: comment.commentId,
            text: comment.body,
          }),
      },
      (pageId, thread, comment, turn) =>
        this.mentions.commented(pageId, thread, comment, turn),
    );
    this.turns = new Turns(context, this.longEdits, this.changes, (trigger) =>
      Promise.resolve(turnInputOf(trigger, this.comments, context.pathOf)),
    );
    this.inboxes = new Inbox({
      state: base.state,
      chats: this.chats,
      tabs: base.tabs,
      people: base.people,
      mayOpen: (userId, pageId) =>
        base.pathOf(pageId) !== null && base.roleOn(userId, pageId) !== null,
      pageExists: (pageId) => base.pathOf(pageId) !== null,
      readsAll: base.isMember,
      nameOf: base.nameOf,
    });
    this.mentions = new Mentions({
      context,
      inbox: this.inboxes,
      turnOf: (turnId) => this.turns.running.get(turnId) ?? null,
      handoffRefusal: (runtimeId, chain) =>
        this.turns.handoffs.refusal(runtimeId, chain),
      firstRefusalOn: (chain, pageId) =>
        this.turns.handoffs.firstRefusalOn(chain, pageId),
      threadChats: this.threadChats,
      mentionThread: (pageId, mentionId, author, body) =>
        this.comments.mentionThread(pageId, mentionId, author, body),
      queue: (chatId, turnId, startedBy, trigger) =>
        this.turns.queue(chatId, turnId, startedBy, trigger),
      replyInThread: async (turn, threadId, body) => {
        await this.comments.act(turn, { kind: "reply", threadId, body });
      },
    });
    this.jobs = new Jobs({
      ...jobOptions,
      state: base.state,
      chats: this.chats,
      tabs: base.tabs,
      isMember: base.isMember,
      workspaceRole: base.workspaceRole,
      mayUse: (userId, runtimeId) => {
        this.runtimes.mayUse(userId, runtimeId);
      },
      createChat: async (chatId, owner, agent, title) => {
        await this.chats.create(
          chatId,
          { type: "chat.created", at: now(), title, owner, agent },
          true,
        );
      },
      queue: (chatId, turnId, startedBy, trigger) =>
        this.turns.queue(chatId, turnId, startedBy, trigger),
    });
    this.undo = new TurnUndo(context);
    this.people = new PersonMirrors(context, this.feed);
    this.inbox = new RuntimeInbox(
      context,
      {
        turns: this.turns,
        writes: this.writes,
        longEdits: this.longEdits,
        tools: {
          comment: commentTool(this.comments),
          ...jobTools(this.jobs, jobOptions.clock.now),
          ...pluginTools(context),
        },
      },
      this.feed,
      this.people,
      this.places,
    );
  }

  async load(): Promise<void> {
    await this.chats.load();
    await this.inboxes.load();
    await this.mentions.load();
    await this.turns.recover();
    await this.jobs.load();
  }

  joined(listener: Subscriber): Promise<void> {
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
    this.jobs.joined(listener);
    return this.inboxes.joined(listener);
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

  async idle(): Promise<void> {
    await this.comments.idle();
    await this.inboxes.idle();
  }

  applied(
    page: LivePage,
    steps: readonly Step[],
    before: LivePage["doc"],
    author: Author,
  ): void {
    this.longEdits.mapThrough(page.id, steps);
    this.comments.mapThrough(page, steps);
    this.mentions.pageChanged(page, steps, before, author);
    if (author.turnId === undefined) return;
    const running =
      this.turns.running.get(author.turnId) ??
      this.inbox.sessions.active.get(author.turnId);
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

  attach(
    owner: Person,
    link: RuntimeLink,
    mirrored: boolean,
  ): RuntimeConnection {
    return this.inbox.attach(owner, link, mirrored);
  }

  paired(runtime: PairedComputer, owner: Person, workspace: string): void {
    this.runtimes.paired(runtime, owner, workspace);
    this.people.reconcileWhere(({ runtimeId }) => runtimeId === runtime.id);
  }

  chatsRunOn(mirror: MirrorOwner): Set<string> {
    return this.chats.onRuntime(mirror.runtimeId, mirror.ownerId);
  }

  mirrorOf(runtimeId: string, person: string | undefined): MirrorOwner | null {
    const record = this.runtimes.get(runtimeId);
    return record === null ? null : this.people.of(record, person);
  }

  mirrorWriteRoleAt(mirror: MirrorOwner, path: string): Role | null {
    const running = this.turns
      .onRuntime(mirror.runtimeId)
      .some((turn) => turn.startedBy.userId === mirror.ownerId);
    return mirrorWriteRole(this.context, mirror, running, path);
  }

  async accessChanged(userId: string): Promise<void> {
    this.inboxes.changed(userId);
    await this.inbox.sessions.accessChanged(userId);
    await this.people.accessChanged(userId);
  }

  async forgetRuntime(runtimeId: string): Promise<void> {
    if (this.runtimes.forget(runtimeId) === null) return;
    this.feed.detach(runtimeId);
    await this.turns.disconnected(runtimeId);
    await this.turns.kick();
  }

  async handle(listener: Subscriber, message: AgentRequest): Promise<void> {
    if (isJobRequest(message)) {
      await this.jobs.handle(listener, message);
      return;
    }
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
        this.chatsMoved(listener.userId);
        return;
      case "chat.delete": {
        this.chats.ownedBy(message.chatId, listener.userId);
        const state = await this.chats.state(message.chatId);
        await this.turns.drop(message.chatId);
        await this.chats.remove(message.chatId);
        await this.jobs.chatDeleted(message.chatId);
        const runtimeIds = new Set(
          (state?.turns ?? []).flatMap((turn) => turn.session?.runtimeId ?? []),
        );
        for (const runtimeId of runtimeIds) {
          this.runtimes.send(runtimeId, {
            v: 1,
            type: "chat.deleted",
            chatId: message.chatId,
          });
        }
        this.chatsMoved(listener.userId);
        return;
      }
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
      case "mention.send":
        await this.mentions.send(listener.userId, message);
        return;
      case "runtime.configure":
        this.runtimes.configure(
          listener.userId,
          message.runtimeId,
          message.change,
        );
        return;
      case "agent.signIn":
      case "agent.signInSecret":
      case "agent.signInCancel":
        this.runtimes.signIn(listener.userId, message);
        return;
      case "places.show":
        this.places.show(listener, message);
        return;
      case "seen.mark":
        await this.inboxes.seen(listener.userId, message.target);
        return;
    }
  }

  close(): void {
    this.jobs.close();
    this.turns.close();
  }

  private async createChat(
    listener: Subscriber,
    chatId: string,
    agent: Of<"chat.create">["agent"],
    title: string | undefined,
  ): Promise<void> {
    this.mayStartTurns(listener.userId);
    if (this.chats.has(chatId)) {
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

  private chatsMoved(userId: string): void {
    this.people.reconcileWhere((mirror) => mirror.ownerId === userId);
  }

  private mayStartTurns(userId: string): void {
    if (!this.context.isMember(userId)) {
      throw new RequestError("forbidden", "Guests cannot use agents");
    }
  }
}
