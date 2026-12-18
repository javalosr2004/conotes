import type { ChatStatus } from "@conotes/protocol";
import type { ChatState, TurnPart, TurnState } from "./chatState";

export function askedIn(part: TurnPart): string | null {
  if (part.kind === "permission" && part.status === "waiting") {
    return part.title;
  }
  if (part.kind === "question" && part.status === "waiting") return part.text;
  if (part.kind === "plugin" && part.status === "waiting") {
    return `${part.replaces === null ? "Install" : "Update"} the plugin ${part.manifest.name}`;
  }
  return null;
}

export function isAsking(turn: TurnState): boolean {
  return turn.parts.some((part) => askedIn(part) !== null);
}

export function chatStatus(state: ChatState): ChatStatus {
  const running = state.turns.find((turn) => turn.status === "running");
  if (running !== undefined) return isAsking(running) ? "asking" : "running";
  if (state.turns.some((turn) => turn.status === "queued")) return "queued";
  return "idle";
}
