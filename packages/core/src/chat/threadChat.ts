import type { TurnTrigger } from "@conotes/protocol";
import type { TurnState } from "./chatState";

export function threadAnswered(trigger: TurnTrigger): string | null {
  return trigger.kind === "comment" || trigger.kind === "mention"
    ? trigger.threadId
    : null;
}

export function closingText(turn: Pick<TurnState, "parts" | "draft">): string {
  const last = turn.parts.at(-1);
  if (turn.draft !== "") {
    return ((last?.kind === "text" ? last.text : "") + turn.draft).trim();
  }
  const said = turn.parts.findLast((part) => part.kind === "text");
  return said?.kind === "text" ? said.text.trim() : "";
}
