import type { TurnTrigger } from "@conotes/protocol";
import type { AgentContext, RunningTurn } from "../agents/agentContext";

export function hopsOf(trigger: TurnTrigger | undefined): number {
  return trigger !== undefined && "hops" in trigger ? (trigger.hops ?? 0) : 0;
}

export function hopsAfter(context: AgentContext, turn: RunningTurn): number {
  return hopsOf(context.chats.liveTurn(turn.chatId, turn.turnId)?.trigger) + 1;
}

export function handoffsAllowed(
  context: AgentContext,
  runtimeId: string,
): number {
  return context.runtimes.get(runtimeId)?.status.agentHandoffs ?? 0;
}

export function handedTooFar(handoffs: number): string {
  return `${String(handoffs)} agents in a row already passed it along`;
}
