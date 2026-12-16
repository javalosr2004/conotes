import assert from "node:assert/strict";
import { test } from "node:test";
import {
  chatEventSchema,
  liveChatEventSchema,
  savedChatEventSchema,
} from "./chatEvent";
import { ids, testExamples, typesOf } from "../testing/examples";

const base = { turnId: ids.turn, at: ids.at };

const savedEvents = [
  {
    type: "turn.started",
    ...base,
    startedBy: "ana",
    agent: "claude-code",
    model: "opus",
    trigger: { kind: "message", text: "Summarize the roadmap" },
  },
  {
    type: "turn.started",
    ...base,
    startedBy: "ana",
    agent: "codex",
    trigger: {
      kind: "comment",
      pageId: ids.page,
      threadId: ids.thread,
      text: "Can you check this?",
    },
  },
  {
    type: "turn.started",
    ...base,
    startedBy: "ana",
    agent: "codex",
    trigger: { kind: "webhook", job: "digest", payload: { items: 3 } },
  },
  { type: "text", ...base, text: "Here is a summary." },
  {
    type: "step.started",
    ...base,
    stepId: "s1",
    title: "Reading Roadmap",
    kind: "read",
  },
  { type: "step.finished", ...base, stepId: "s1", status: "completed" },
  { type: "edit.started", ...base, editId: "e1", path: "Roadmap.md" },
  {
    type: "edit.applied",
    ...base,
    editId: "e1",
    path: "Roadmap.md",
    version: 12,
  },
  {
    type: "edit.rejected",
    ...base,
    editId: "e2",
    path: "Roadmap.md",
    reason: "A viewer's agent cannot change pages",
  },
  { type: "artifact.written", ...base, path: "Roadmap/chart.svg" },
  {
    type: "permission.asked",
    ...base,
    requestId: "p1",
    title: "Run fetch.py",
    options: [
      { optionId: "allow", name: "Allow once", kind: "allow_once" },
      { optionId: "deny", name: "Deny", kind: "reject_once" },
    ],
  },
  {
    type: "permission.answered",
    ...base,
    requestId: "p1",
    optionId: "allow",
    answeredBy: "ana",
  },
  {
    type: "permission.answered",
    ...base,
    requestId: "p2",
    optionId: null,
    answeredBy: "ana",
  },
  {
    type: "question.asked",
    ...base,
    questionId: "q1",
    text: "Which quarter?",
    choices: ["Q1", "Q2"],
  },
  {
    type: "question.answered",
    ...base,
    questionId: "q1",
    answer: "Q2",
    answeredBy: "ana",
  },
  {
    type: "source.found",
    ...base,
    url: "https://example.com/report",
    title: "Report",
  },
  { type: "turn.finished", ...base, stopReason: "end_turn" },
  { type: "turn.failed", ...base, error: "The agent exited" },
];

const liveEvents = [
  { type: "text.delta", ...base, delta: "Here " },
  {
    type: "edit.writing",
    ...base,
    editId: "e1",
    path: "Roadmap.md",
    delta: "## Q2\n",
  },
  {
    type: "artifact.writing",
    ...base,
    path: "Roadmap/chart.svg",
    delta: "<svg ",
  },
];

testExamples("saved chat event", savedChatEventSchema, {
  accepts: savedEvents,
  rejects: [
    ...liveEvents,
    { type: "text", ...base },
    { type: "text", turnId: "x", at: ids.at, text: "a" },
    { type: "text", ...base, text: "a", at: "yesterday" },
    { type: "step.started", ...base, stepId: "s1", title: "x", kind: "dance" },
    {
      type: "permission.asked",
      ...base,
      requestId: "p1",
      title: "x",
      options: [],
    },
    { type: "edit.started", ...base, editId: "e1", path: "../secrets.md" },
    { type: "source.found", ...base, url: "not a url" },
    { type: "turn.finished", ...base, stopReason: "bored" },
    { type: "chat.renamed", ...base },
  ],
});

testExamples("live chat event", liveChatEventSchema, {
  accepts: liveEvents,
  rejects: [...savedEvents.slice(0, 2), { type: "text.delta", ...base }],
});

testExamples("chat event", chatEventSchema, {
  accepts: [...savedEvents, ...liveEvents],
  rejects: [{}, { type: "text" }],
});

test("every chat event type has an example", () => {
  const saved = savedChatEventSchema.options.map(
    (option) => option.shape.type.value,
  );
  const live = liveChatEventSchema.options.map(
    (option) => option.shape.type.value,
  );
  assert.deepEqual(new Set(typesOf(savedEvents)), new Set(saved));
  assert.deepEqual(new Set(typesOf(liveEvents)), new Set(live));
  assert.equal(saved.length, 15);
});
