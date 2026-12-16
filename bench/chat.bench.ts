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

function longEditOf(chunks: number): ChatEvent[] {
  const base = { turnId: turnId(0), at };
  const edit = { ...base, editId: "edit-1", path: "Roadmap.md" };
  const events: ChatEvent[] = [
    { type: "chat.created", at, title: "Chat", owner: "ana", agent },
    {
      type: "turn.queued",
      ...base,
      startedBy: "ana",
      agent,
      trigger: { kind: "message", text: "Go", context: null },
    },
    { type: "turn.started", ...base },
    { type: "edit.started", ...edit, via: "stream", stepId: null },
  ];
  for (let index = 0; index < chunks; index += 1) {
    events.push({ type: "edit.writing", ...edit, delta: "- a line\n" });
  }
  events.push({ type: "edit.applied", ...edit, version: 1 });
  return events;
}

export function benchChat(): void {
  for (const chunks of [2000, 20_000]) {
    const events = longEditOf(chunks);
    measure(
      `reduceChat.hot: long edit, ${String(chunks)} chunks`,
      () => foldChat(chatId, events),
      5,
    );
  }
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
