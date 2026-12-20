import assert from "node:assert/strict";
import { test } from "node:test";
import { isAsking } from "./chatStatus";
import fc from "fast-check";
import { chatEventSchema, savedChatEventSchema } from "@conotes/protocol";
import type { ChatEvent } from "@conotes/protocol";
import type { ChatState } from "./chatState";
import { chatLiveTail } from "./chatLiveTail";
import { chatStatus } from "./chatStatus";
import { foldChat, isLiveChatEvent, reduceChat } from "./reduceChat.hot";
import {
  agent,
  at,
  chatEvents,
  chatId,
  chatScript,
  turnIds,
} from "./testing/chatScript";

const [turnId = "", secondTurnId = ""] = turnIds;
const base = { turnId, at };
const later = "2026-12-15T10:31:00.000Z";

function withoutLive(state: ChatState): ChatState {
  return {
    ...state,
    turns: state.turns.map((turn) => ({
      ...turn,
      draft: "",
      parts: turn.parts.map((part) =>
        part.kind === "edit" ? { ...part, writing: "" } : part,
      ),
    })),
  };
}

const saved = (events: readonly ChatEvent[]): ChatEvent[] =>
  events.filter((event) => !isLiveChatEvent(event));

const created: ChatEvent = {
  type: "chat.created",
  at,
  title: "Chat",
  owner: "ana",
  agent,
};

function queued(id = turnId): ChatEvent {
  return {
    type: "turn.queued",
    turnId: id,
    at,
    startedBy: "ana",
    agent,
    trigger: { kind: "message", text: "Go", context: null },
  };
}

const running: ChatEvent[] = [
  created,
  queued(),
  { type: "turn.started", ...base },
];

function turnOf(state: ChatState, id = turnId) {
  const turn = state.turns.find((item) => item.turnId === id);
  assert.ok(turn);
  return turn;
}

test("every generated event is a valid chat event", () => {
  fc.assert(
    fc.property(chatScript, (scripts) => {
      for (const event of chatEvents(scripts)) {
        assert.ok(chatEventSchema.safeParse(event).success, event.type);
      }
    }),
  );
});

test("saved events alone give the live state without its streamed parts", () => {
  fc.assert(
    fc.property(chatScript, (scripts) => {
      const events = chatEvents(scripts);
      for (let end = 0; end <= events.length; end += 1) {
        const prefix = events.slice(0, end);
        assert.deepEqual(
          withoutLive(foldChat(chatId, prefix)),
          foldChat(chatId, saved(prefix)),
        );
      }
    }),
  );
});

test("a finished chat replays to exactly its live state", () => {
  fc.assert(
    fc.property(chatScript, (scripts) => {
      const events = chatEvents(scripts);
      const replayed = foldChat(chatId, saved(events));
      assert.deepEqual(foldChat(chatId, events), replayed);
      for (const turn of replayed.turns) {
        assert.equal(turn.draft, "");
        assert.ok(
          turn.parts.every((p) => p.kind !== "edit" || p.writing === ""),
        );
      }
    }),
  );
});

test("saved events plus the live tail rebuild the live state mid-turn", () => {
  fc.assert(
    fc.property(chatScript, (scripts) => {
      const events = chatEvents(scripts);
      for (let end = 0; end <= events.length; end += 1) {
        const prefix = events.slice(0, end);
        const live = foldChat(chatId, prefix);
        const tail = chatLiveTail(live, later);
        assert.deepEqual(foldChat(chatId, [...saved(prefix), ...tail]), live);
      }
    }),
  );
});

test("the reply and open edits show every streamed character once, in order", () => {
  fc.assert(
    fc.property(chatScript, (scripts) => {
      const events = chatEvents(scripts);
      for (let end = 0; end <= events.length; end += 1) {
        const prefix = events.slice(0, end);
        for (const turn of foldChat(chatId, prefix).turns) {
          const streamed = prefix
            .flatMap((event) =>
              event.type === "text.delta" && event.turnId === turn.turnId
                ? [event.delta]
                : [],
            )
            .join("");
          const shown = turn.parts
            .flatMap((part) => (part.kind === "text" ? [part.text] : []))
            .join("");
          assert.equal(shown + turn.draft, streamed);
          for (const part of turn.parts) {
            if (part.kind !== "edit" || part.status !== "open") continue;
            const written = prefix
              .flatMap((event) =>
                (event.type === "edit.writing" ||
                  event.type === "artifact.writing") &&
                event.editId === part.editId &&
                event.turnId === turn.turnId
                  ? [event.delta]
                  : [],
              )
              .join("");
            assert.equal(part.writing, written);
          }
        }
      }
    }),
  );
});

test("live text streams into the draft and saved text moves it into parts", () => {
  const state = foldChat(chatId, [
    ...running,
    { type: "text.delta", ...base, delta: "Hello " },
    { type: "text.delta", ...base, delta: "world" },
    { type: "text", ...base, text: "Hello " },
  ]);
  const turn = turnOf(state);
  assert.equal(turn.draft, "world");
  assert.deepEqual(turn.parts, [{ kind: "text", text: "Hello " }]);
  const next = turnOf(
    reduceChat(state, { type: "text", ...base, text: "world" }),
  );
  assert.equal(next.draft, "");
  assert.deepEqual(next.parts, [{ kind: "text", text: "Hello world" }]);
});

test("a turn moves from queued to running to finished", () => {
  const steps: ChatEvent[] = [created, queued(), queued(secondTurnId)];
  const queuedState = foldChat(chatId, steps);
  assert.equal(chatStatus(queuedState), "queued");
  assert.equal(turnOf(queuedState).status, "queued");
  const runningState = reduceChat(queuedState, {
    type: "turn.started",
    ...base,
  });
  assert.equal(chatStatus(runningState), "running");
  const asking = reduceChat(runningState, {
    type: "permission.asked",
    ...base,
    requestId: "p1",
    title: "Edit Roadmap.md",
    stepId: null,
    options: [{ optionId: "ok", name: "Allow", kind: "allow_once" }],
  });
  assert.equal(chatStatus(asking), "asking");
  const done = reduceChat(asking, {
    type: "turn.finished",
    ...base,
    stopReason: "end_turn",
  });
  assert.equal(turnOf(done).status, "finished");
  assert.equal(turnOf(done).endedAt, at);
  assert.equal(chatStatus(done), "queued");
  assert.equal(turnOf(done, secondTurnId).status, "queued");
});

test("a queued turn cancelled before it starts ends as cancelled", () => {
  const state = foldChat(chatId, [
    created,
    queued(),
    { type: "turn.finished", ...base, stopReason: "cancelled" },
  ]);
  assert.equal(turnOf(state).status, "cancelled");
  assert.equal(turnOf(state).startedAt, null);
  assert.equal(chatStatus(state), "idle");
});

test("ending a turn stops its steps and expires unanswered prompts", () => {
  const state = foldChat(chatId, [
    ...running,
    {
      type: "step.started",
      ...base,
      stepId: "s1",
      title: "Run",
      kind: "execute",
      paths: [],
    },
    { type: "question.asked", ...base, questionId: "q1", text: "Which?" },
    { type: "text.delta", ...base, delta: "half" },
    { type: "turn.failed", ...base, error: "The computer disconnected" },
  ]);
  const turn = turnOf(state);
  assert.equal(turn.status, "failed");
  assert.equal(turn.error, "The computer disconnected");
  assert.equal(turn.draft, "");
  assert.deepEqual(
    turn.parts.map((part) => ("status" in part ? part.status : part.kind)),
    ["stopped", "expired"],
  );
});

test("a proposed plugin asks for the person until it is answered or the turn ends", () => {
  const proposed = {
    type: "plugin.proposed",
    ...base,
    proposalId: "p1",
    manifest: {
      id: "checklist",
      name: "Checklist",
      version: "1.1.0",
      apiVersion: 1,
    },
    replaces: "1.0.0",
  } as const;
  const waiting = foldChat(chatId, [...running, proposed]);
  assert.equal(isAsking(turnOf(waiting)), true);
  const failed = reduceChat(waiting, {
    type: "plugin.answered",
    ...base,
    proposalId: "p1",
    outcome: "failed",
    error: "It changed",
  });
  assert.equal(isAsking(turnOf(failed)), false);
  assert.deepEqual(turnOf(failed).parts, [
    {
      kind: "plugin",
      proposalId: "p1",
      manifest: proposed.manifest,
      replaces: "1.0.0",
      status: "failed",
      error: "It changed",
    },
  ]);
  const ended = reduceChat(waiting, {
    type: "turn.failed",
    ...base,
    error: "The computer disconnected",
  });
  const [part] = turnOf(ended).parts;
  assert.equal(part?.kind === "plugin" && part.status, "expired");
});

test("a resent message and events for unknown turns change nothing", () => {
  const state = foldChat(chatId, running);
  assert.equal(reduceChat(state, queued()), state);
  assert.equal(
    reduceChat(state, {
      type: "text",
      turnId: secondTurnId,
      at,
      text: "stray",
    }),
    state,
  );
});

test("edits settle, undo per edit or per turn, and move to chat", () => {
  const edit = (editId: string) => ({ ...base, editId, path: "Roadmap.md" });
  const state = foldChat(chatId, [
    ...running,
    { type: "edit.started", ...edit("e1"), via: "tool", stepId: "e1" },
    { type: "edit.applied", ...edit("e1"), version: 4 },
    { type: "edit.applied", ...edit("e2"), version: 5 },
    { type: "edit.started", ...edit("e3"), via: "stream", stepId: null },
    { type: "edit.writing", ...edit("e3"), delta: "## Q2" },
    { type: "edit.applied", ...edit("e3"), version: 6 },
    { type: "edit.moved", ...base, editId: "e3", text: "## Q2" },
    { type: "turn.finished", ...base, stopReason: "end_turn" },
    { type: "turn.undone", ...base, editId: "e1", undoneBy: "ana" },
  ]);
  const edits = turnOf(state).parts.filter((part) => part.kind === "edit");
  assert.deepEqual(
    edits.map((part) => [part.editId, part.via, part.status, part.writing]),
    [
      ["e1", "tool", "undone", ""],
      ["e2", null, "applied", ""],
      ["e3", "stream", "moved", ""],
    ],
  );
  assert.equal(turnOf(state).undone, null);
  const whole = reduceChat(state, {
    type: "turn.undone",
    ...base,
    editId: null,
    undoneBy: "ana",
  });
  assert.deepEqual(turnOf(whole).undone, { by: "ana", at });
  assert.ok(
    turnOf(whole).parts.every(
      (p) => p.kind !== "edit" || p.status !== "applied",
    ),
  );
});

test("a long edit closed with nothing written settles as empty, not edited", () => {
  const edit = { ...base, editId: "e1", path: "Roadmap.md" };
  const state = foldChat(chatId, [
    ...running,
    { type: "edit.started", ...edit, via: "stream", stepId: null },
    { type: "edit.writing", ...edit, delta: "\n\n" },
    { type: "edit.empty", ...edit },
    { type: "turn.finished", ...base, stopReason: "end_turn" },
    { type: "turn.undone", ...base, editId: null, undoneBy: "ana" },
  ]);
  const part = turnOf(state).parts[0];
  assert.ok(part?.kind === "edit");
  assert.deepEqual([part.status, part.writing], ["empty", ""]);
});

test("artifact edits are marked and keep their streamed content separately", () => {
  const edit = { ...base, editId: "e1", path: "Roadmap/chart.svg" };
  const state = foldChat(chatId, [
    ...running,
    { type: "edit.started", ...edit, via: "stream", stepId: null },
    { type: "artifact.writing", ...edit, delta: "<svg " },
    { type: "text.delta", ...base, delta: "Drawing" },
  ]);
  const part = turnOf(state).parts[0];
  assert.ok(part?.kind === "edit");
  assert.equal(part.artifact, true);
  assert.equal(part.writing, "<svg ");
  assert.deepEqual(chatLiveTail(state, later), [
    { type: "artifact.writing", ...edit, at: later, delta: "<svg " },
    { type: "text.delta", turnId, at: later, delta: "Drawing" },
  ]);
});

test("sources are listed once and chat details follow their latest event", () => {
  const state = foldChat(chatId, [
    ...running,
    { type: "source.found", ...base, url: "https://example.com/a" },
    { type: "source.found", ...base, url: "https://example.com/a", title: "A" },
    { type: "chat.renamed", at, title: "Roadmap" },
    { type: "chat.agentChosen", at, agent: { ...agent, model: "opus" } },
  ]);
  assert.deepEqual(turnOf(state).sources, [
    { url: "https://example.com/a", title: null },
  ]);
  assert.equal(state.title, "Roadmap");
  assert.equal(state.agent?.model, "opus");
  assert.equal(state.owner, "ana");
});

test("only text.delta, edit.writing and artifact.writing are live", () => {
  const events = chatEvents([{ actions: [], ending: "end_turn" }]);
  for (const event of events) {
    assert.equal(
      isLiveChatEvent(event),
      !savedChatEventSchema.safeParse(event).success,
    );
  }
});
