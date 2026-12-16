import type { LiveChatEvent } from "@conotes/protocol";
import type { ChatState } from "./chatState";

export function chatLiveTail(state: ChatState, at: string): LiveChatEvent[] {
  return state.turns.flatMap((turn): LiveChatEvent[] => {
    if (turn.status !== "running") return [];
    const writing = turn.parts.flatMap((part): LiveChatEvent[] =>
      part.kind === "edit" && part.writing !== ""
        ? [
            {
              type: part.artifact ? "artifact.writing" : "edit.writing",
              turnId: turn.turnId,
              at,
              editId: part.editId,
              path: part.path,
              delta: part.writing,
            },
          ]
        : [],
    );
    const draft: LiveChatEvent[] =
      turn.draft === ""
        ? []
        : [{ type: "text.delta", turnId: turn.turnId, at, delta: turn.draft }];
    return [...writing, ...draft];
  });
}
