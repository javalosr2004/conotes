import type { ChatStatus } from "@conotes/protocol";
import type { ChatState, TurnState } from "./chatState";

function isAsking(turn: TurnState): boolean {
  return turn.parts.some(
    (part) =>
      (part.kind === "permission" || part.kind === "question") &&
      part.status === "waiting",
  );
}

export function chatStatus(state: ChatState): ChatStatus {
  const running = state.turns.find((turn) => turn.status === "running");
  if (running !== undefined) return isAsking(running) ? "asking" : "running";
  if (state.turns.some((turn) => turn.status === "queued")) return "queued";
  return "idle";
}
