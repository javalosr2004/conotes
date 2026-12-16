import type { TurnState } from "@conotes/core";

export interface Heard {
  turnId: string;
  status: TurnState["status"];
  text: number;
  prompts: number;
}

export function committedText(turn: TurnState): string {
  return turn.parts
    .map((part) => (part.kind === "text" ? part.text : ""))
    .join("");
}

export function waitingPrompts(turn: TurnState): string[] {
  return turn.parts.flatMap((part) =>
    part.kind === "permission" && part.status === "waiting"
      ? [part.title]
      : part.kind === "question" && part.status === "waiting"
        ? [part.text]
        : [],
  );
}

export function announcementFor(
  heard: Heard | null,
  turn: TurnState,
  agent: string,
): string | null {
  const same = heard?.turnId === turn.turnId;
  const text = committedText(turn);
  const prompts = waitingPrompts(turn);
  const said: string[] = [];
  if (!same || heard.status !== turn.status) {
    if (turn.status === "running") said.push(`${agent} is working.`);
    if (turn.status === "failed")
      said.push(`${agent} failed: ${turn.error ?? ""}`);
    if (turn.status === "cancelled") said.push(`${agent} stopped.`);
  }
  const from = same ? heard.text : 0;
  if (text.length > from) said.push(text.slice(from).slice(0, 600));
  if (prompts.length > (same ? heard.prompts : 0)) {
    said.push(`${agent} needs your answer: ${prompts.at(-1) ?? ""}`);
  }
  if (turn.status === "finished" && (!same || heard.status !== "finished")) {
    said.push(`${agent} is done.`);
  }
  return said.length === 0 ? null : said.join(" ");
}
