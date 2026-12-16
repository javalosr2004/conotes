import { isStatePath } from "@conotes/core";
import type { RuntimeToServerMessage } from "@conotes/protocol";
import { now } from "../chats/chatBook";
import type { Comments } from "../comments/comments";
import { RequestError } from "../workspace/requestError";
import { noteWritingStep } from "./agentContext";
import type { AgentContext, RunningTurn } from "./agentContext";
import type { AgentWrites } from "./agentWrites";
import type { LongEdits } from "./longEdits";
import type { Person, RuntimeLink, RuntimeRecord } from "./runtimes";
import type { Turns } from "./turns";

type FromRuntime<T extends RuntimeToServerMessage["type"]> = Extract<
  RuntimeToServerMessage,
  { type: T }
>;
type TurnMessage = Extract<RuntimeToServerMessage, { turnId: string }>;

export interface RuntimeConnection {
  receive: (message: RuntimeToServerMessage) => Promise<void>;
  detach: () => Promise<void>;
}

interface TurnParts {
  turns: Turns;
  writes: AgentWrites;
  longEdits: LongEdits;
  comments: Comments;
}

export class RuntimeInbox {
  constructor(
    private readonly context: AgentContext,
    private readonly parts: TurnParts,
  ) {}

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
            if (record?.link === link) await this.fromRuntime(record, message);
            return;
          }
          record = this.context.runtimes.hello(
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
          await this.parts.turns.kick();
        }),
      detach: () =>
        inOrder(async () => {
          if (record === null) return;
          if (!this.context.runtimes.disconnect(record, link)) return;
          await this.parts.turns.disconnected(record.id);
        }),
    };
  }

  private async fromRuntime(
    record: RuntimeRecord,
    message: RuntimeToServerMessage,
  ): Promise<void> {
    switch (message.type) {
      case "runtime.hello":
      case "mirror.since":
      case "agent.signInStep":
        return;
      case "runtime.status":
        this.context.runtimes.update(record, message.status);
        await this.parts.turns.kick();
        return;
      case "file.changed": {
        const by = message.by;
        const writer =
          by === undefined ? null : this.parts.turns.of(by.chatId, by.turnId);
        const own = writer?.runtimeId === record.id ? writer : null;
        await this.parts.writes.fileChanged(
          this.parts.turns.onRuntime(record.id),
          own,
          message,
        );
        if (own !== null && by?.editId != null) {
          this.parts.longEdits.dropDraft(own, by.editId);
        }
        return;
      }
      case "file.moved":
      case "file.removed":
        await this.context.rescan();
        return;
      case "state.changed":
        if (!isStatePath(message.path)) return;
        await this.context.state.changed(
          message.path.split("/").slice(1).join("/"),
          this.parts.turns.onRuntime(record.id).length > 0,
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
      case "comment.act": {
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
          await this.parts.writes.hold(turn, path);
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
      case "comment.act":
        await this.commentAct(turn, message);
        return;
    }
  }

  private async commentAct(
    turn: RunningTurn,
    message: FromRuntime<"comment.act">,
  ): Promise<void> {
    const result = await this.parts.comments.act(turn, message.action).then(
      (threadId) => ({ kind: "done" as const, threadId }),
      (error: unknown) => ({
        kind: "refused" as const,
        error:
          error instanceof RequestError ? error.message : "Could not comment",
      }),
    );
    this.context.runtimes.send(turn.runtimeId, {
      v: 1,
      type: "comment.acted",
      chatId: turn.chatId,
      turnId: turn.turnId,
      requestId: message.requestId,
      result,
    });
  }
}
