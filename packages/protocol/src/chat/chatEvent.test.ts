import assert from "node:assert/strict";
import { test } from "node:test";
import {
  chatEventSchema,
  liveChatEventSchema,
  runtimeTurnEventSchema,
  savedChatEventSchema,
} from "./chatEvent";
import { chatSummarySchema } from "./chatSummary";
import { agentChoice, ids, testExamples, typesOf } from "../testing/examples";
import {
  liveEvents,
  runtimeTurnEvents,
  savedEvents,
} from "../testing/chatExamples";

const base = { turnId: ids.turn, at: ids.at };

testExamples("saved chat event", savedChatEventSchema, {
  accepts: savedEvents,
  rejects: [
    ...liveEvents,
    { type: "text", ...base },
    { type: "text", ...base, text: "" },
    { type: "text", turnId: "x", at: ids.at, text: "a" },
    { type: "text", ...base, text: "a", at: "yesterday" },
    {
      type: "step.started",
      ...base,
      stepId: "s1",
      title: "x",
      kind: "dance",
      paths: [],
    },
    { type: "step.started", ...base, stepId: "s1", title: "x", kind: "read" },
    {
      type: "permission.asked",
      ...base,
      requestId: "p1",
      title: "x",
      stepId: null,
      options: [],
    },
    {
      type: "permission.answered",
      ...base,
      requestId: "p1",
      optionId: null,
      answeredBy: "ana",
    },
    {
      type: "edit.started",
      ...base,
      editId: "e1",
      path: "../secrets.md",
      via: "tool",
      stepId: null,
    },
    {
      type: "edit.started",
      ...base,
      editId: "e1",
      path: "a.md",
      via: "magic",
      stepId: null,
    },
    { type: "source.found", ...base, url: "not a url" },
    { type: "source.found", ...base, url: "file:///etc/passwd" },
    { type: "turn.finished", ...base, stopReason: "bored" },
    { type: "turn.queued", ...base, startedBy: "ana", agent: agentChoice },
    {
      type: "turn.queued",
      ...base,
      startedBy: "ana",
      agent: agentChoice,
      trigger: { kind: "message", text: "   ", context: null },
    },
    {
      type: "chat.created",
      at: ids.at,
      title: "",
      owner: "ana",
      agent: agentChoice,
    },
    { type: "chat.renamed", ...base, title: "x" },
    { type: "turn.undone", ...base, undoneBy: "ana" },
  ],
});

testExamples("live chat event", liveChatEventSchema, {
  accepts: liveEvents,
  rejects: [
    ...savedEvents.slice(0, 2),
    { type: "text.delta", ...base },
    { type: "text.delta", ...base, delta: "" },
    {
      type: "artifact.writing",
      ...base,
      path: "chart.svg",
      delta: "<svg",
    },
  ],
});

testExamples("chat event", chatEventSchema, {
  accepts: [...savedEvents, ...liveEvents],
  rejects: [{}, { type: "text" }],
});

testExamples("runtime turn event", runtimeTurnEventSchema, {
  accepts: runtimeTurnEvents,
  rejects: [
    { type: "text", text: "a" },
    { type: "turn.finished", stopReason: "end_turn" },
    { type: "text.delta", ...base, delta: "a" },
    { type: "edit.applied", editId: "e1", path: "a.md", version: 1 },
  ],
});

testExamples("chat summary", chatSummarySchema, {
  accepts: [
    {
      id: ids.chat,
      title: "Roadmap help",
      owner: "ana",
      agent: agentChoice,
      status: "asking",
      createdAt: ids.at,
      updatedAt: ids.at,
    },
  ],
  rejects: [
    {
      id: ids.chat,
      title: "Roadmap help",
      owner: "ana",
      agent: agentChoice,
      status: "sleeping",
      createdAt: ids.at,
      updatedAt: ids.at,
    },
  ],
});

test("every chat event type has an example", () => {
  const saved = savedChatEventSchema.options.map(
    (option) => option.shape.type.value,
  );
  const live = liveChatEventSchema.options.map(
    (option) => option.shape.type.value,
  );
  const runtime = runtimeTurnEventSchema.options.map(
    (option) => option.shape.type.value,
  );
  assert.deepEqual(new Set(typesOf(savedEvents)), new Set(saved));
  assert.deepEqual(new Set(typesOf(liveEvents)), new Set(live));
  assert.deepEqual(new Set(typesOf(runtimeTurnEvents)), new Set(runtime));
});

test("runtime turn events become saved or live events once stamped", () => {
  for (const event of runtimeTurnEvents) {
    assert.ok(chatEventSchema.safeParse({ ...event, ...base }).success);
  }
});
