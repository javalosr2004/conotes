import { foldChat } from "@conotes/core";
import { measure } from "./measure";

type ChatEvent =
  Parameters<typeof foldChat>[1] extends Iterable<infer Event> ? Event : never;

const chatId = "5a6b7c8d-9e0f-4a1b-9c2d-3e4f5a6b7c8d";
const at = "2026-12-15T10:30:00.000Z";
const agent = { runtimeId: "mac", agent: "claude-code" };

function turnId(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
}

function chatOf(turns: number, deltas: number): ChatEvent[] {
  const events: ChatEvent[] = [
    { type: "chat.created", at, title: "Chat", owner: "ana", agent },
  ];
  for (let index = 0; index < turns; index += 1) {
    const base = { turnId: turnId(index), at };
    events.push(
      {
        type: "turn.queued",
        ...base,
        startedBy: "ana",
        agent,
        trigger: { kind: "message", text: "Go", context: null },
      },
      { type: "turn.started", ...base },
    );
    for (let step = 0; step < deltas; step += 1) {
      events.push({ type: "text.delta", ...base, delta: "word " });
      if (step % 50 === 49) {
        events.push({ type: "text", ...base, text: "word ".repeat(50) });
      }
    }
    events.push({ type: "turn.finished", ...base, stopReason: "end_turn" });
  }
  return events;
}

export function benchChat(): void {
  for (const turns of [50, 200]) {
    const events = chatOf(turns, 500);
    const saved = events.filter((event) => event.type !== "text.delta");
    measure(
      `reduceChat.hot: ${String(turns)} turns live`,
      () => foldChat(chatId, events),
      5,
    );
    measure(`reduceChat.hot: ${String(turns)} turns saved`, () =>
      foldChat(chatId, saved),
    );
  }
}
