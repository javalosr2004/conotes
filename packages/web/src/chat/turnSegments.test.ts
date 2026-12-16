import assert from "node:assert/strict";
import { test } from "node:test";
import { foldChat } from "@conotes/core";
import type { TurnState } from "@conotes/core";
import type { ChatEvent } from "@conotes/protocol";
import { turnSegments } from "./turnSegments";

const at = "2026-12-16T10:00:00.000Z";
const turnId = "00000000-0000-4000-8000-0000000000bb";
const chatId = "00000000-0000-4000-8000-0000000000aa";
const agent = { runtimeId: "mac", agent: "claude-code" };

function turnAfter(events: ChatEvent[]): TurnState {
  const chat = foldChat(chatId, [
    {
      type: "turn.queued",
      turnId,
      at,
      startedBy: "me",
      agent,
      trigger: { kind: "message", text: "Go", context: null },
    },
    { type: "turn.started", turnId, at },
    ...events,
  ]);
  const turn = chat.turns[0];
  if (turn === undefined) throw new Error("no turn");
  return turn;
}

function shape(turn: TurnState): string[] {
  return turnSegments(turn).map((segment) =>
    segment.kind === "text"
      ? `${segment.key}:${segment.text}${segment.streaming ? "…" : ""}`
      : segment.key,
  );
}

test("the streaming draft joins the text before it, so flushing it changes nothing on screen", () => {
  const streaming = turnAfter([
    { type: "text.delta", turnId, at, delta: "Hello there" },
  ]);
  const flushed = turnAfter([
    { type: "text.delta", turnId, at, delta: "Hello there" },
    { type: "text", turnId, at, text: "Hello " },
  ]);
  assert.deepEqual(shape(streaming), ["text-0:Hello there…"]);
  assert.deepEqual(shape(flushed), ["text-0:Hello there…"]);
});

test("steps in a row group together, and a step shown as an edit card is left out", () => {
  const step = (stepId: string, title: string): ChatEvent => ({
    type: "step.started",
    turnId,
    at,
    stepId,
    title,
    kind: "read",
    paths: [],
  });
  const turn = turnAfter([
    step("r1", "Read Roadmap.md"),
    step("r2", "Read Welcome.md"),
    step("e1", "Edit Roadmap.md"),
    {
      type: "edit.started",
      turnId,
      at,
      editId: "e1",
      path: "Roadmap.md",
      via: "tool",
      stepId: "e1",
    },
    { type: "text.delta", turnId, at, delta: "Done." },
  ]);
  const segments = turnSegments(turn);
  assert.deepEqual(shape(turn), ["step-0", "edit-3", "text-4:Done.…"]);
  const steps = segments[0];
  assert.ok(steps?.kind === "steps");
  assert.deepEqual(
    steps.steps.map((item) => item.stepId),
    ["r1", "r2"],
  );
});
