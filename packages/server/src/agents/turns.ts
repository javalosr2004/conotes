import { chatTitleFrom, closingText, threadAnswered } from "@conotes/core";
import type { TurnState } from "@conotes/core";
import type {
  AgentChoice,
  PluginUses,
  RuntimeToServerMessage,
  SavedChatEvent,
  TurnInput,
  TurnTrigger,
} from "@conotes/protocol";
import { now } from "../chats/chatBook";
import { RequestError } from "../workspace/requestError";
import { caretPeer } from "./agentContext";
import type { AgentContext, RunningTurn } from "./agentContext";
import type { LongEdits } from "./longEdits";
import type { Person, RuntimeRecord } from "./runtimes";
import type { TurnChanges } from "./turnChanges";
import { saveTurnRecord } from "./turnHistory";
import { HandoffBudget, chainOf } from "../mentions/handoffs";

const cancelTimeoutMs = 10_000;
const waitingOnOthersLimit = 20;
const commentLimit = 20_000;

export type InputOf = (
  trigger: TurnTrigger,
  turn: TurnState,
) => Promise<TurnInput | null>;

type Ending = Extract<RuntimeToServerMessage, { type: "turn.ended" }>["result"];

function resumeOf(
  turns: readonly TurnState[],
  agent: AgentChoice,
): { sessionId: string } | null {
  for (const turn of [...turns].reverse()) {
    const session = turn.session;
    if (
      session !== null &&
      session.runtimeId === agent.runtimeId &&
      session.agent === agent.agent
    ) {
      return { sessionId: session.sessionId };
    }
  }
  return null;
}

export function pagesAbove(
  input: TurnInput,
  pageAt: AgentContext["pageAt"],
): string[] {
  const page =
    input.kind === "message" || input.kind === "comment" ? input.page : null;
  if (page === null) return [];
  const folders = page.path.split("/").slice(0, -1);
  const above = folders.map((_name, index) =>
    pageAt(`${folders.slice(0, index + 1).join("/")}.md`),
  );
  return [
    page.pageId,
    ...above.toReversed().flatMap((ref) => (ref === null ? [] : [ref.pageId])),
  ];
}

export class Turns {
  readonly running = new Map<string, RunningTurn>();
  readonly handoffs: HandoffBudget;
  private kicking: Promise<void> = Promise.resolve();

  constructor(
    private readonly context: AgentContext,
    private readonly longEdits: LongEdits,
    private readonly changes: TurnChanges,
    private readonly inputOf: InputOf,
    private readonly replyInThread: (
      turn: RunningTurn,
      threadId: string,
      body: string,
    ) => Promise<void>,
  ) {
    this.handoffs = new HandoffBudget(context);
  }

  async recover(): Promise<void> {
    for (const state of this.context.chats.busyStates()) {
      for (const turn of state.turns) {
        if (turn.status !== "running") continue;
        await this.context.chats.append(state.chatId, {
          type: "turn.failed",
          turnId: turn.turnId,
          at: now(),
          error: "The server restarted",
        });
      }
    }
  }

  of(chatId: string, turnId: string): RunningTurn | null {
    const turn = this.running.get(turnId);
    return turn?.chatId === chatId ? turn : null;
  }

  onRuntime(runtimeId: string): RunningTurn[] {
    return [...this.running.values()].filter(
      (turn) => turn.runtimeId === runtimeId,
    );
  }

  async queue(
    chatId: string,
    turnId: string,
    startedBy: string,
    trigger: TurnTrigger,
  ): Promise<void> {
    const state = await this.context.chats.state(chatId);
    if (state?.agent == null) {
      throw new RequestError("not-found", "No such chat");
    }
    if (state.turns.some((turn) => turn.turnId === turnId)) return;
    const chain = chainOf(trigger);
    const refusal =
      chain === null
        ? null
        : this.handoffs.refusal(state.agent.runtimeId, chain);
    if (refusal !== null) {
      throw new RequestError("forbidden", `Not started: ${refusal}`);
    }
    const events: SavedChatEvent[] = [
      {
        type: "turn.queued",
        turnId,
        at: now(),
        startedBy,
        agent: state.agent,
        trigger,
      },
    ];
    const tooMany = this.tooManyWaiting(state.agent.runtimeId, startedBy);
    if (tooMany !== null) {
      events.push({ type: "turn.failed", turnId, at: now(), error: tooMany });
    } else if (chain !== null) {
      this.handoffs.take(chain);
    }
    const text = trigger.kind === "message" ? trigger.text : null;
    if (
      text !== null &&
      state.turns.length === 0 &&
      !this.context.chats.named(chatId)
    ) {
      const title = chatTitleFrom(text);
      if (title !== null) {
        events.push({ type: "chat.renamed", at: now(), title });
      }
    }
    await this.context.chats.append(chatId, ...events);
    await this.kick();
  }

  async cancel(chatId: string, turnId: string): Promise<void> {
    const turn = this.context.chats.liveTurn(chatId, turnId);
    if (turn?.status === "queued") {
      await this.context.chats.append(chatId, {
        type: "turn.finished",
        turnId,
        at: now(),
        stopReason: "cancelled",
      });
      return;
    }
    const running = this.of(chatId, turnId);
    if (running?.stopTimer !== null) return;
    running.stopTimer = setTimeout(() => {
      this.end(running, { kind: "finished", stopReason: "cancelled" }).catch(
        (error: unknown) => {
          console.error("Could not stop a turn", error);
        },
      );
    }, cancelTimeoutMs);
    this.context.runtimes.send(running.runtimeId, {
      v: 1,
      type: "turn.cancel",
      chatId,
      turnId,
    });
  }

  async drop(chatId: string): Promise<void> {
    for (const turn of [...this.running.values()]) {
      if (turn.chatId !== chatId) continue;
      this.running.delete(turn.turnId);
      this.settle(turn);
      this.changes.finish(turn.turnId);
      this.longEdits.abortFor(turn);
      await this.context.teamEdits?.close(this.context, turn);
      this.context.runtimes.send(turn.runtimeId, {
        v: 1,
        type: "turn.cancel",
        chatId,
        turnId: turn.turnId,
      });
      await this.release(turn);
    }
  }

  async disconnected(runtimeId: string): Promise<void> {
    for (const turn of this.onRuntime(runtimeId)) {
      await this.end(turn, {
        kind: "failed",
        error: "The computer disconnected",
      });
    }
  }

  async end(turn: RunningTurn, ending: Ending): Promise<void> {
    if (this.running.get(turn.turnId) !== turn) return;
    this.running.delete(turn.turnId);
    this.settle(turn);
    await this.longEdits.closeFor(turn);
    if (ending.kind === "finished" && ending.stopReason !== "cancelled") {
      await this.postReply(turn);
    }
    await this.context.teamEdits?.close(this.context, turn);
    const record = this.changes.finish(turn.turnId);
    if (record !== null) {
      await saveTurnRecord(this.context, turn.turnId, record);
    }
    await this.context.chats.append(
      turn.chatId,
      ending.kind === "finished"
        ? {
            type: "turn.finished",
            turnId: turn.turnId,
            at: now(),
            stopReason: ending.stopReason,
          }
        : {
            type: "turn.failed",
            turnId: turn.turnId,
            at: now(),
            error: ending.error,
          },
    );
    for (const pageId of turn.touched) {
      await this.context.pages.snapshotNow(pageId, turn.startedBy.userId, {
        chatId: turn.chatId,
        turnId: turn.turnId,
      });
    }
    await this.release(turn);
  }

  private async postReply(turn: RunningTurn): Promise<void> {
    if (turn.answering === null) return;
    const state = this.context.chats.liveTurn(turn.chatId, turn.turnId);
    const body = state === null ? "" : closingText(state);
    if (body === "") return;
    await this.replyInThread(
      turn,
      turn.answering,
      body.slice(0, commentLimit),
    ).catch((error: unknown) => {
      console.error("Could not post an agent's reply in its thread", error);
    });
  }

  close(): void {
    for (const turn of this.running.values()) this.settle(turn);
  }

  private settle(turn: RunningTurn): void {
    turn.over = true;
    this.context.plugins?.turnEnded(turn.turnId);
    if (turn.stopTimer !== null) clearTimeout(turn.stopTimer);
  }

  private async pluginsOf(userId: string): Promise<PluginUses[]> {
    try {
      return (await this.context.plugins?.usesOf(userId)) ?? [];
    } catch (error) {
      console.error("Could not read a person's plugins for a turn", error);
      return [];
    }
  }

  private async release(turn: RunningTurn): Promise<void> {
    for (const message of this.context.presence.remove(
      caretPeer(turn).clientId,
    )) {
      this.context.broadcast(message);
    }
    for (const hold of turn.holds.values()) {
      const release = await hold.catch(() => null);
      await release?.();
    }
    this.context.runtimes.workingChanged(turn.runtimeId);
    void this.kick();
  }

  kick(): Promise<void> {
    this.kicking = this.kicking
      .then(() => this.startReady())
      .catch((error: unknown) => {
        console.error("Could not start a turn", error);
      });
    return this.kicking;
  }

  private async startReady(): Promise<void> {
    let failed = false;
    for (const state of this.context.chats.busyStates()) {
      if (state.turns.some((turn) => turn.status === "running")) continue;
      const turn = state.turns.find((item) => item.status === "queued");
      if (turn === undefined) continue;
      const refusal = this.refusal(turn);
      if (refusal !== null) {
        await this.context.chats.append(state.chatId, {
          type: "turn.failed",
          turnId: turn.turnId,
          at: now(),
          error: refusal,
        });
        failed = true;
        continue;
      }
      const runtime = this.context.runtimes.online(turn.agent.runtimeId);
      if (runtime === null) continue;
      if (this.onRuntime(runtime.id).length >= runtime.status.maxTurns) {
        continue;
      }
      await this.start(
        state.chatId,
        turn,
        runtime,
        resumeOf(state.turns, turn.agent),
      );
    }
    if (failed) void this.kick();
  }

  private tooManyWaiting(runtimeId: string, startedBy: string): string | null {
    const record = this.context.runtimes.get(runtimeId);
    if (record === null || record.owner.userId === startedBy) return null;
    const waiting = this.context.chats
      .busyStates()
      .flatMap((state) => state.turns)
      .filter(
        (turn) =>
          turn.status === "queued" &&
          turn.startedBy === startedBy &&
          turn.agent.runtimeId === runtimeId,
      ).length;
    return waiting < waitingOnOthersLimit
      ? null
      : `You already have ${String(waitingOnOthersLimit)} runs waiting for ${record.status.name}, the most allowed on someone else's computer`;
  }

  private refusal(turn: TurnState): string | null {
    if (!this.context.isMember(turn.startedBy)) {
      return `${this.context.nameOf(turn.startedBy)} is no longer a member of this workspace`;
    }
    return this.context.runtimes.unusableReason(
      turn.agent.runtimeId,
      turn.startedBy,
    );
  }

  private async start(
    chatId: string,
    turn: TurnState,
    runtime: RuntimeRecord,
    resume: { sessionId: string } | null,
  ): Promise<void> {
    const { status } = runtime;
    const startedBy: Person = {
      userId: turn.startedBy,
      name: this.context.nameOf(turn.startedBy),
    };
    const role = this.context.workspaceRole(turn.startedBy);
    const running: RunningTurn = {
      chatId,
      turnId: turn.turnId,
      chain: chainOf(turn.trigger) ?? turn.turnId,
      runtimeId: turn.agent.runtimeId,
      agent: turn.agent,
      agentName:
        status.agents.find((agent) => agent.id === turn.agent.agent)?.name ??
        turn.agent.agent,
      startedBy,
      attended:
        chainOf(turn.trigger) === null &&
        turn.trigger.kind !== "job" &&
        turn.trigger.kind !== "webhook",
      over: false,
      answering: threadAnswered(turn.trigger),
      role,
      edits: new Set(),
      writingSteps: new Map(),
      holds: new Map(),
      touched: new Set(),
      stopTimer: null,
    };
    this.running.set(turn.turnId, running);
    await this.context.chats.append(chatId, {
      type: "turn.started",
      turnId: turn.turnId,
      at: now(),
    });
    const input = await this.inputOf(turn.trigger, turn);
    if (input === null) {
      await this.end(running, {
        kind: "failed",
        error: "The comment this turn answers is gone",
      });
      return;
    }
    this.context.runtimes.send(running.runtimeId, {
      v: 1,
      type: "turn.plugins",
      chatId,
      turnId: turn.turnId,
      plugins: await this.pluginsOf(turn.startedBy),
    });
    if (input.kind === "comment") {
      this.context.runtimes.send(running.runtimeId, {
        v: 1,
        type: "turn.postsReply",
        chatId,
        turnId: turn.turnId,
      });
    }
    this.context.runtimes.send(running.runtimeId, {
      v: 1,
      type: "turn.start",
      chatId,
      turnId: turn.turnId,
      agent: turn.agent,
      startedBy,
      role,
      input,
      resume,
      pages: pagesAbove(input, this.context.pageAt),
      ...(runtime.mirrored && runtime.owner.userId !== startedBy.userId
        ? { mirror: startedBy.userId }
        : {}),
    });
    this.context.runtimes.workingChanged(running.runtimeId);
  }
}
