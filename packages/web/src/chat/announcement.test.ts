import assert from "node:assert/strict";
import { test } from "node:test";
import { foldChat } from "@conotes/core";
import type { TurnState } from "@conotes/core";
import type { ChatEvent } from "@conotes/protocol";
import { announcementFor, committedText, waitingPrompts } from "./announcement";
import type { Heard } from "./announcement";

const at = "2026-12-16T10:00:00.000Z";
const turnId = "00000000-0000-4000-8000-0000000000bb";
const agent = { runtimeId: "mac", agent: "claude-code" };

function turnAfter(events: ChatEvent[]): TurnState {
  const chat = foldChat("00000000-0000-4000-8000-0000000000aa", [
    {
      type: "turn.queued",
      turnId,
      at,
      startedBy: "me",
      agent,
      trigger: { kind: "message", text: "Go", context: null },
    },
    ...events,
  ]);
  const turn = chat.turns[0];
  if (turn === undefined) throw new Error("no turn");
  return turn;
}

function heard(turn: TurnState): Heard {
  return {
    turnId: turn.turnId,
    status: turn.status,
    text: committedText(turn).length,
    prompts: waitingPrompts(turn).length,
  };
}

test("saved text is read once, the unsaved draft not at all", () => {
  const started = turnAfter([
    { type: "turn.started", turnId, at },
    { type: "text.delta", turnId, at, delta: "Hel" },
  ]);
  assert.equal(
    announcementFor(null, started, "Claude"),
    "Claude is working.",
    "the draft is not read while it streams",
  );
  const saved = turnAfter([
    { type: "turn.started", turnId, at },
    { type: "text", turnId, at, text: "Hello there." },
  ]);
  assert.equal(
    announcementFor(heard(started), saved, "Claude"),
    "Hello there.",
  );
  assert.equal(announcementFor(heard(saved), saved, "Claude"), null);
});

test("a prompt and the end of the turn are announced", () => {
  const running = turnAfter([{ type: "turn.started", turnId, at }]);
  const asking = turnAfter([
    { type: "turn.started", turnId, at },
    {
      type: "permission.asked",
      turnId,
      at,
      requestId: "p1",
      title: "Run tests",
      stepId: null,
      options: [{ optionId: "ok", name: "Allow once", kind: "allow_once" }],
    },
  ]);
  assert.equal(
    announcementFor(heard(running), asking, "Claude"),
    "Claude needs your answer: Run tests",
  );
  const failed = turnAfter([
    { type: "turn.started", turnId, at },
    { type: "turn.failed", turnId, at, error: "The agent crashed" },
  ]);
  assert.equal(
    announcementFor(heard(running), failed, "Claude"),
    "Claude failed: The agent crashed",
  );
  const finished = turnAfter([
    { type: "turn.started", turnId, at },
    { type: "turn.finished", turnId, at, stopReason: "end_turn" },
  ]);
  assert.equal(
    announcementFor(heard(running), finished, "Claude"),
    "Claude is done.",
  );
});
