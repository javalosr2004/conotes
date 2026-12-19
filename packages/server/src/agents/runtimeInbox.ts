import type { Comments } from "../comments/comments";
import { PageSessions } from "./pageSessions";
import { isStatePath } from "@conotes/core";
import { isPageTool } from "@conotes/protocol";
import type { RuntimeToServerMessage } from "@conotes/protocol";
import { now } from "../chats/chatBook";
import { noteWritingStep } from "./agentContext";
import type { AgentContext, RunningTurn } from "./agentContext";
import type { AgentWrites } from "./agentWrites";
import type { LongEdits } from "./longEdits";
import type { MirrorFeed } from "../mirror/mirrorFeed";
import type { PersonMirrors } from "./personMirrors";
import type { PlacesRelay } from "./placesRelay";
import type { Person, RuntimeLink, RuntimeRecord } from "./runtimes";
import { callServerTool, waitsForPerson } from "./serverTools";
import type { ServerToolHandlers, ServerToolResult } from "./serverTools";
import type { Turns } from "./turns";

type TurnMessage = Extract<RuntimeToServerMessage, { turnId: string }>;

export interface RuntimeConnection {
  receive: (message: RuntimeToServerMessage) => Promise<void>;
  detach: () => Promise<void>;
}

interface TurnParts {
  comments: Comments;
  turns: Turns;
  writes: AgentWrites;
  longEdits: LongEdits;
  tools: ServerToolHandlers;
}

export class RuntimeInbox {
  readonly sessions: PageSessions;
  constructor(
    private readonly context: AgentContext,
    private readonly parts: TurnParts,
    private readonly feed: MirrorFeed,
    private readonly people: PersonMirrors,
    private readonly places: PlacesRelay,
  ) {
    this.sessions = new PageSessions(
      context,
      parts.writes,
      parts.longEdits,
      parts.comments,
      parts.tools,
    );
  }

  attach(
    owner: Person,
    link: RuntimeLink,
    mirrored: boolean,
  ): RuntimeConnection {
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
            if (record?.link === link) await this.fromRuntime(record, message);
            return;
          }
          const wasShared =
            this.context.runtimes.get(message.runtimeId)?.status.shared ??
            false;
          record = this.context.runtimes.hello(
            message.runtimeId,
            owner,
            link,
            message.status,
            mirrored,
            message.publicKey,
          );
          if (record === null) {
            console.error(
              `Refused a computer claiming ${message.runtimeId}, which someone else owns`,
            );
            return;
          }
          if (mirrored) this.people.attach(record, link, owner.userId);
          await this.statusChanged(record, wasShared);
        }),
      detach: () =>
        inOrder(async () => {
          await this.sessions.disconnect(link);
          if (record === null) return;
          if (!this.context.runtimes.disconnect(record, link)) return;
          if (mirrored) this.feed.detach(record.id);
          await this.parts.turns.disconnected(record.id);
        }),
    };
  }

  private async statusChanged(
    record: RuntimeRecord,
    wasShared: boolean,
  ): Promise<void> {
    if (record.status.shared !== wasShared) {
      this.feed.refreshSoon();
      if (!record.status.shared) {
        this.people.reconcileWhere((mirror) => mirror.runtimeId === record.id);
      }
    }
    await this.parts.turns.kick();
  }

  private async fromRuntime(
    record: RuntimeRecord,
    message: RuntimeToServerMessage,
  ): Promise<void> {
    const person = "mirror" in message ? message.mirror : undefined;
    const mirror = this.people.of(record, person);
    if (record.mirrored && mirror === null) {
      if (person !== undefined) this.people.reconcile(record, person);
      return;
    }
    const turns = this.parts.turns
      .onRuntime(record.id)
      .filter(
        (turn) => mirror === null || turn.startedBy.userId === mirror.ownerId,
      );
    switch (message.type) {
      case "pageEdit.send":
        return this.sessions.receive(record, message);
      case "runtime.hello":
        return;
      case "places.shown":
        this.places.shown(record, message);
        return;
      case "mirror.since":
        if (mirror !== null && record.link !== null) {
          this.people.attach(record, record.link, mirror.ownerId);
          await this.feed.since(mirror, message.seq, message.epoch);
        }
        return;
      case "runtime.status": {
        const wasShared = record.status.shared;
        this.context.runtimes.update(record, message.status);
        await this.statusChanged(record, wasShared);
        return;
      }
      case "file.changed": {
        const by = message.by;
        const writer =
          by === undefined ? null : this.parts.turns.of(by.chatId, by.turnId);
        const own = writer !== null && turns.includes(writer) ? writer : null;
        if (this.context.teamEdits) {
          await this.context.teamEdits.file(this.context, turns, own, message);
          return;
        }
        await this.parts.writes.fileChanged(turns, own, message, mirror);
        if (own !== null && by?.editId != null) {
          this.parts.longEdits.dropDraft(own, by.editId);
        }
        return;
      }
      case "file.moved":
        await this.context.teamEdits?.forward(message);
        if (mirror === null) await this.context.rescan();
        else {
          await this.parts.writes.mirrorMoved(
            turns,
            mirror,
            message.from,
            message.to,
          );
        }
        return;
      case "file.removed":
        await this.context.teamEdits?.forward(message);
        if (mirror === null) await this.context.rescan();
        else await this.parts.writes.mirrorRemoved(turns, mirror, message.path);
        return;
      case "file.opaque":
        if (mirror === null) await this.context.rescan();
        return;
      case "state.changed":
        if (mirror !== null || !isStatePath(message.path)) return;
        await this.context.state.changed(
          message.path.split("/").slice(1).join("/"),
          turns.length > 0,
        );
        return;
      case "session.ready":
      case "turn.event":
      case "turn.ended":
      case "edit.target":
      case "edit.start":
      case "edit.chunk":
      case "edit.end":
      case "edit.draft":
      case "edit.dropped":
      case "tool.call": {
        const turn = this.parts.turns.of(message.chatId, message.turnId);
        if (turn?.runtimeId !== record.id) return;
        await this.forTurn(turn, message);
      }
    }
  }

  private async forTurn(
    turn: RunningTurn,
    message: TurnMessage,
  ): Promise<void> {
    if (
      this.context.teamEdits &&
      (message.type === "edit.target" ||
        message.type === "edit.start" ||
        message.type === "edit.chunk" ||
        message.type === "edit.end" ||
        message.type === "edit.draft" ||
        message.type === "edit.dropped")
    )
      return this.context.teamEdits.edit(this.context, turn, message);
    switch (message.type) {
      case "session.ready":
        await this.context.chats.append(turn.chatId, {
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
          if (!this.context.teamEdits) await this.parts.writes.hold(turn, path);
        }
        if (message.event.type === "text.delta") {
          await this.context.chats.live(turn.chatId, {
            ...message.event,
            turnId: turn.turnId,
            at: now(),
          });
        } else {
          await this.context.chats.append(turn.chatId, {
            ...message.event,
            turnId: turn.turnId,
            at: now(),
          });
        }
        return;
      case "turn.ended":
        await this.parts.turns.end(turn, message.result);
        this.feed.refreshSoon();
        return;
      case "edit.target":
        await this.parts.writes.target(turn, message);
        return;
      case "edit.start":
        await this.parts.longEdits.start(turn, message);
        return;
      case "edit.chunk":
        await this.parts.longEdits.chunk(turn, message);
        return;
      case "edit.end":
        await this.parts.longEdits.end(turn, message.editId);
        return;
      case "edit.draft":
        await this.parts.longEdits.draft(turn, message);
        return;
      case "edit.dropped":
        this.parts.longEdits.dropDraft(turn, message.editId);
        return;
      case "tool.call": {
        const answering = this.answerTool(turn, message);
        if (waitsForPerson(message.name)) {
          answering.catch((error: unknown) => {
            console.error("Could not answer a waiting tool", error);
          });
        } else await answering;
        return;
      }
    }
  }

  private toolResult(
    turn: RunningTurn,
    name: string,
    input: Record<string, unknown>,
  ): Promise<ServerToolResult> {
    const { teamEdits } = this.context;
    return teamEdits !== undefined && isPageTool(name)
      ? teamEdits.tool(turn, name, input)
      : callServerTool(this.parts.tools, turn, name, input);
  }

  private async answerTool(
    turn: RunningTurn,
    message: Extract<TurnMessage, { type: "tool.call" }>,
  ): Promise<void> {
    this.context.runtimes.send(turn.runtimeId, {
      v: 1,
      type: "tool.result",
      chatId: turn.chatId,
      turnId: turn.turnId,
      requestId: message.requestId,
      ...(await this.toolResult(turn, message.name, message.input)),
    });
  }
}
