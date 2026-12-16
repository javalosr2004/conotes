import type { ChatState } from "@conotes/core";
import { useEffect, useRef, useState } from "react";
import { agentName } from "../agents/agentChoice";
import { useAgents } from "../agents/useAgents";
import { announcementFor, committedText, waitingPrompts } from "./announcement";
import type { Heard } from "./announcement";

export function useAnnouncement(chat: ChatState | undefined): string {
  const runtimes = useAgents((state) => state.runtimes);
  const heard = useRef<Heard | null>(null);
  const [message, setMessage] = useState("");
  const turn = chat?.turns.at(-1);
  useEffect(() => {
    if (turn === undefined) return;
    const first = heard.current === null;
    const said = announcementFor(
      heard.current,
      turn,
      agentName(runtimes, turn.agent),
    );
    heard.current = {
      turnId: turn.turnId,
      status: turn.status,
      text: committedText(turn).length,
      prompts: waitingPrompts(turn).length,
    };
    if (!first && said !== null) setMessage(said);
  }, [turn, runtimes]);
  return message;
}
