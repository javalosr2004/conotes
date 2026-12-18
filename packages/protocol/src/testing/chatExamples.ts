import { agentChoice, anchor, ids } from "./examples";
import { jobTriggers } from "./jobExamples";

const base = { turnId: ids.turn, at: ids.at };

export const runtimeTurnEvents = [
  { type: "text.delta", delta: "Here " },
  {
    type: "step.started",
    stepId: "s1",
    title: "Reading Roadmap",
    kind: "read",
    paths: ["Roadmap.md"],
  },
  {
    type: "step.updated",
    stepId: "s1",
    title: "Read Roadmap.md",
    paths: ["Roadmap.md"],
  },
  { type: "step.finished", stepId: "s1", status: "completed" },
  {
    type: "source.found",
    url: "https://example.com/report",
    title: "Report",
  },
  {
    type: "permission.asked",
    requestId: "p1",
    title: "Run fetch.py",
    stepId: "s2",
    options: [
      { optionId: "allow", name: "Allow once", kind: "allow_once" },
      { optionId: "deny", name: "Deny", kind: "reject_once" },
    ],
  },
  {
    type: "question.asked",
    questionId: "q1",
    text: "Which quarter?",
    choices: ["Q1", "Q2"],
  },
  { type: "page.shown", path: "Roadmap/chart.svg" },
];

export const savedEvents = [
  {
    type: "chat.created",
    at: ids.at,
    title: "Roadmap help",
    owner: "ana",
    agent: agentChoice,
  },
  {
    type: "chat.created",
    at: ids.at,
    title: "Tighten the dates",
    owner: "ana",
    agent: agentChoice,
    thread: { pageId: ids.page, threadId: ids.thread },
  },
  { type: "chat.renamed", at: ids.at, title: "Q2 planning" },
  {
    type: "chat.agentChosen",
    at: ids.at,
    agent: { runtimeId: "mac", agent: "codex", effort: "high" },
  },
  {
    type: "turn.queued",
    ...base,
    startedBy: "ana",
    agent: agentChoice,
    trigger: {
      kind: "message",
      text: "Summarize the roadmap",
      context: { pageId: ids.page, selection: anchor },
    },
  },
  {
    type: "turn.queued",
    ...base,
    startedBy: "ana",
    agent: agentChoice,
    trigger: { kind: "message", text: "Hello", context: null },
  },
  {
    type: "turn.queued",
    ...base,
    startedBy: "ana",
    agent: agentChoice,
    trigger: {
      kind: "comment",
      pageId: ids.page,
      threadId: ids.thread,
      commentId: ids.comment,
      text: "Can you check this?",
    },
  },
  {
    type: "turn.queued",
    ...base,
    startedBy: "ana",
    agent: agentChoice,
    trigger: {
      kind: "mention",
      pageId: ids.page,
      threadId: null,
      commentId: null,
      by: "Codex",
      text: "@Claude can you check this?",
      chain: ids.turn,
    },
  },
  ...jobTriggers.map((trigger) => ({
    type: "turn.queued",
    ...base,
    startedBy: "ana",
    agent: agentChoice,
    trigger,
  })),
  { type: "turn.started", ...base },
  {
    type: "session.started",
    ...base,
    runtimeId: "mac",
    agent: "claude-code",
    sessionId: "sess-1",
    resumed: false,
  },
  { type: "text", ...base, text: "Here is a summary." },
  ...runtimeTurnEvents
    .filter((event) => event.type !== "text.delta")
    .map((event) => ({ ...event, ...base })),
  {
    type: "edit.started",
    ...base,
    editId: "e1",
    path: "Roadmap.md",
    via: "tool",
    stepId: "e1",
  },
  {
    type: "edit.started",
    ...base,
    editId: "e2",
    path: "Roadmap.md",
    via: "stream",
    stepId: null,
  },
  {
    type: "edit.applied",
    ...base,
    editId: "e1",
    path: "Roadmap.md",
    version: 12,
  },
  {
    type: "edit.applied",
    ...base,
    editId: "e3",
    path: "Roadmap/chart.svg",
    version: null,
  },
  {
    type: "edit.rejected",
    ...base,
    editId: "e2",
    path: "Roadmap.md",
    reason: "A viewer's agent cannot change pages",
  },
  { type: "edit.empty", ...base, editId: "e2", path: "Roadmap.md" },
  { type: "edit.moved", ...base, editId: "e2", text: "I will now add..." },
  {
    type: "permission.answered",
    ...base,
    requestId: "p1",
    optionId: "allow",
    answeredBy: "ana",
  },
  {
    type: "question.answered",
    ...base,
    questionId: "q1",
    answer: "Q2",
    answeredBy: "ana",
  },
  {
    type: "plugin.proposed",
    ...base,
    proposalId: ids.turn,
    manifest: {
      id: "checklist",
      name: "Checklist",
      version: "1.0.0",
      apiVersion: 1,
      blocks: [{ language: "checklist", description: "Boxes to tick" }],
    },
    replaces: null,
  },
  {
    type: "plugin.answered",
    ...base,
    proposalId: ids.turn,
    outcome: "installed",
  },
  { type: "turn.finished", ...base, stopReason: "end_turn" },
  { type: "turn.failed", ...base, error: "The agent exited" },
  { type: "turn.undone", ...base, editId: null, undoneBy: "ana" },
  { type: "turn.undone", ...base, editId: "e1", undoneBy: "ana" },
];

export const liveEvents = [
  { type: "text.delta", ...base, delta: "Here " },
  {
    type: "edit.writing",
    ...base,
    editId: "e2",
    path: "Roadmap.md",
    delta: "## Q2\n",
  },
  {
    type: "artifact.writing",
    ...base,
    editId: "e3",
    path: "Roadmap/chart.svg",
    delta: "<svg ",
  },
];
