import type { ServerToRuntimeMessage } from "@conotes/protocol";
import { randomUUID } from "node:crypto";
import { readThreads } from "../comments/threadFiles";
import type { Comments } from "../comments/comments";
import { requestOf } from "../mentions/mentions";
import { canEditAs, canCommentAs, mentionsInDoc } from "@conotes/core";
import type { RuntimeToServerMessage } from "@conotes/protocol";
import { sha256Of } from "../mirror/mirrorIndex";
import { caretPeer, turnRoleAt, writeRefusal } from "./agentContext";
import type { AgentContext, RunningTurn } from "./agentContext";
import type { AgentWrites } from "./agentWrites";
import type { LongEdits } from "./longEdits";
import { callServerTool } from "./serverTools";
import type { ServerToolHandlers } from "./serverTools";
import type { RuntimeLink, RuntimeRecord } from "./runtimes";
import { readTurnRecord, saveTurnRecord } from "./turnHistory";
import { TurnUndo } from "./undoTurn";

type Request = Extract<RuntimeToServerMessage, { type: "pageEdit.send" }>;
type Details = Pick<
  Extract<ServerToRuntimeMessage, { type: "pageEdit.result" }>,
  "listing" | "location" | "marks" | "reply"
>;
type Outcome = NonNullable<RunningTurn["pageEdit"]>["outcome"];
interface Session {
  link: RuntimeLink;
  turn: RunningTurn;
  paths: Map<string, string>;
}

export class PageSessions {
  private readonly sessions = new Map<string, Session>();
  private readonly completed = new Map<string, Details>();
  readonly active = new Map<string, RunningTurn>();
  constructor(
    private readonly context: AgentContext,
    private readonly writes: AgentWrites,
    private readonly long: LongEdits,
    private readonly comments: Comments,
    private readonly tools: ServerToolHandlers,
  ) {}

  async receive(record: RuntimeRecord, message: Request): Promise<void> {
    const link = record.link;
    if (link === null || !record.mirrored) return;
    const { label, token, edit } = message;
    const key =
      "local-" +
      sha256Of(JSON.stringify([record.id, record.owner.userId, label]));
    const opening = edit.kind === "open" || edit.kind === "start";
    const details: Details = {};
    const receipt = key + token;
    const previous = this.completed.get(receipt);
    if (
      previous &&
      (edit.kind === "end" || edit.kind === "write") &&
      this.context.isMember(record.owner.userId) &&
      canEditAs(this.context.workspaceRole(record.owner.userId))
    ) {
      link.send({
        v: 1,
        type: "pageEdit.result",
        label,
        token,
        outcome: "applied",
        ...previous,
      });
      return;
    }
    const outcome = await this.handle(record, link, key, edit, details).catch(
      () => (opening ? ("refused" as const) : ("rejected" as const)),
    );
    if (
      outcome === "applied" &&
      (edit.kind === "end" || edit.kind === "write")
    ) {
      this.completed.set(receipt, details);
      if (this.completed.size > 2048)
        this.completed.delete(this.completed.keys().next().value ?? "");
    }
    if (outcome !== null)
      link.send({
        v: 1,
        type: "pageEdit.result",
        label,
        token,
        outcome,
        ...(outcome === "applied" ? details : {}),
      });
  }

  private async handle(
    record: RuntimeRecord,
    link: RuntimeLink,
    key: string,
    edit: Request["edit"],
    details: Details,
  ): Promise<Outcome | null> {
    const { owner, id: runtimeId } = record;
    const { userId } = owner;
    const session = this.sessions.get(key);
    const role = this.context.workspaceRole(userId);
    const allowed = this.context.isMember(userId) && canEditAs(role);
    if (!this.context.isMember(userId))
      return edit.kind === "open" || edit.kind === "start"
        ? "refused"
        : "rejected";
    if (edit.kind === "post") {
      const { message } = edit;
      if (!canCommentAs(this.context.roleOn(userId, message.pageId)))
        return "rejected";
      const tab = {
        userId,
        clientId: key,
        pagesOnly: true,
        send: () => undefined,
      };
      if (message.type === "comment.create")
        await this.comments.create(tab, message);
      else await this.comments.reply(tab, message);
      return "applied";
    }
    if (edit.kind === "threads" || edit.kind === "list") {
      const pageId =
        edit.kind === "threads"
          ? edit.pageId
          : this.context.pageAt(edit.path)?.pageId;
      if (!pageId) return "rejected";
      const path = this.context.pathOf(pageId);
      if (!path || !this.context.roleOn(userId, pageId)) return "rejected";
      const threads = await readThreads(this.context.state, pageId);
      for (const thread of threads)
        for (const comment of thread.comments) delete comment.sentTo;
      details.listing = { path, threads };
      return "applied";
    }
    if (edit.kind === "place") {
      const { pageId, body, mentionId } = edit;
      if (!canEditAs(this.context.roleOn(userId, pageId))) return "rejected";
      const author = edit.person
        ? { kind: "person" as const, userId, name: this.context.nameOf(userId) }
        : session?.link === link
          ? {
              kind: "agent" as const,
              agent: session.turn.agent.agent,
              onBehalfOf: userId,
              name: session.turn.agentName,
            }
          : null;
      if (!author) return "rejected";
      const doc = this.context.pages.liveDoc(pageId);
      const mention = doc
        ? mentionsInDoc(doc).find((m) => m.id === mentionId)
        : undefined;
      if (edit.person && mention?.target.kind !== "agent") return "rejected";
      const placed = await this.comments.mentionThread(
        pageId,
        mentionId,
        author,
        edit.person && mention ? requestOf(mention) : body,
      );
      if (!placed) return "rejected";
      details.location = { pageId, ...placed };
      return "applied";
    }
    if (edit.kind === "open") {
      if (session?.link === link || !canCommentAs(role)) return "refused";
      if (session) await this.finish(key, session);
      const turnId = randomUUID();
      const turn: RunningTurn = {
        turnId,
        chatId: randomUUID(),
        chain: turnId,
        agent: { agent: edit.agent ?? "local", runtimeId },
        agentName: edit.name,
        runtimeId,
        role,
        startedBy: owner,
        attended: false,
        over: false,
        answering: null,
        stopTimer: null,
        edits: new Set(),
        writingSteps: new Map(),
        holds: new Map(),
        touched: new Set(),
        pageEdit: { outcome: "opened" },
      };
      this.sessions.set(key, { turn, link, paths: new Map() });
      this.active.set(turnId, turn);
      return "opened";
    }
    const part =
      "part" in edit && edit.part !== null ? sha256Of(key + edit.part) : null;
    if (edit.kind === "undo") {
      if (!allowed || session) return "rejected";
      const { changes } = await readTurnRecord(this.context.state, key, part);
      const paths = [
        ...changes.pages.map((p) => this.context.pathOf(p.pageId)),
        ...changes.files.map((f) => f.path),
      ];
      if (
        paths.some(
          (p) =>
            p === null ||
            writeRefusal(this.context.roleAt(userId, p), p) !== null,
        )
      )
        return "rejected";
      return (await new TurnUndo(this.context).revert(changes, userId)) === null
        ? "applied"
        : "rejected";
    }
    if (edit.kind === "write" && (!allowed || session?.link !== link))
      await this.context.mirrors.resend(
        { runtimeId, ownerId: userId },
        edit.path,
      );
    if (session?.link !== link)
      return edit.kind === "start" ? "refused" : "rejected";
    const { turn, paths } = session;
    if (
      edit.kind === "anchor" ||
      edit.kind === "reply" ||
      edit.kind === "resolve"
    ) {
      await this.comments.act(
        turn,
        edit.kind === "anchor" ? { ...edit, kind: "open" } : edit,
        (pageId, threadId, commentId) => {
          details.location = { pageId, threadId, commentId };
        },
      );
      return "applied";
    }
    if (edit.kind === "tool") {
      const { name, input } = edit;
      details.reply = await callServerTool(this.tools, turn, name, input);
      return "applied";
    }
    if (edit.kind === "close" || !allowed) {
      await this.finish(key, session);
      return allowed
        ? "applied"
        : edit.kind === "start"
          ? "refused"
          : "rejected";
    }
    if (part === null || !turn.pageEdit) return "rejected";
    const path = "path" in edit ? edit.path : paths.get(part);
    if (
      path === undefined ||
      writeRefusal(turnRoleAt(this.context, turn, path), path) !== null
    ) {
      if (edit.kind === "write")
        await this.context.mirrors.resend(
          { runtimeId, ownerId: userId },
          edit.path,
        );
      return edit.kind === "start" ? "refused" : "rejected";
    }
    const address = {
      v: 1 as const,
      chatId: turn.chatId,
      turnId: turn.turnId,
      editId: part,
    };
    turn.pageEdit.outcome = "rejected";
    turn.pageEdit.marks = [];
    switch (edit.kind) {
      case "target":
        await this.writes.target(turn, {
          ...address,
          type: "edit.target",
          path,
          find: edit.find,
          stepId: part,
        });
        break;
      case "draft":
      case "start": {
        if (paths.has(part)) return "refused";
        paths.set(part, path);
        const fields = { ...address, path, find: edit.find };
        if (edit.kind === "draft")
          await this.long.draft(turn, { ...fields, type: "edit.draft" });
        else {
          await this.long.start(turn, {
            ...fields,
            type: "edit.start",
            mode: edit.mode,
          });
          return turn.pageEdit.outcome;
        }
        break;
      }
      case "chunk":
        await this.long.chunk(turn, {
          ...address,
          type: "edit.chunk",
          delta: edit.delta,
        });
        break;
      case "drop":
        paths.delete(part);
        this.long.dropDraft(turn, part);
        break;
      case "end":
        paths.delete(part);
        await this.long.end(turn, part);
        if (turn.pageEdit.marks.length) details.marks = turn.pageEdit.marks;
        return turn.pageEdit.outcome;
      case "write": {
        const { content, baseVersion, before, baseSha256 } = edit;
        await this.writes.fileChanged(
          [turn],
          turn,
          {
            v: 1,
            type: "file.changed",
            path,
            content,
            baseVersion,
            before,
            baseSha256,
            by: address,
          },
          { runtimeId, ownerId: userId },
        );
        if (turn.pageEdit.marks.length) details.marks = turn.pageEdit.marks;
        this.long.dropDraft(turn, part);
        paths.delete(part);
        return turn.pageEdit.outcome;
      }
    }
    return null;
  }

  async disconnect(link: RuntimeLink): Promise<void> {
    for (const [key, s] of this.sessions)
      if (s.link === link) await this.finish(key, s);
  }

  async accessChanged(userId: string): Promise<void> {
    for (const [key, s] of this.sessions) {
      if (s.turn.startedBy.userId !== userId) continue;
      if (
        !this.context.isMember(userId) ||
        !canEditAs(this.context.workspaceRole(userId)) ||
        [...s.turn.holds.keys()].some(
          (id) => !canEditAs(this.context.roleOn(userId, id)),
        ) ||
        [...s.paths.values()].some(
          (path) => !canEditAs(this.context.roleAt(userId, path)),
        )
      )
        await this.finish(key, s);
    }
  }

  private async finish(key: string, { turn }: Session): Promise<void> {
    this.sessions.delete(key);
    this.active.delete(turn.turnId);
    this.long.abortFor(turn);
    for (const message of this.context.presence.remove(
      caretPeer(turn).clientId,
    ))
      this.context.broadcast(message);
    try {
      const changes = this.writes.changes.finish(turn.turnId);
      if (changes) await saveTurnRecord(this.context, key, changes, true);
      for (const id of turn.touched)
        await this.context.pages.snapshotNow(id, turn.startedBy.userId, {
          chatId: turn.chatId,
          turnId: turn.turnId,
        });
    } finally {
      for (const hold of turn.holds.values()) {
        const release = await hold.catch(() => null);
        await release?.();
      }
    }
  }
}
