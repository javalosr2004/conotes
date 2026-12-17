import {
  runtimeToServerMessageSchema,
  serverToRuntimeMessageSchema,
} from "./runtimeMessage";
import { agentChoice, ids, sealed, testExamples } from "../testing/examples";
import { runtimeStatus } from "../testing/socketExamples";
import {
  runtimeToServerMessages,
  serverToRuntimeMessages,
} from "../testing/runtimeExamples";

const turn = { v: 1, chatId: ids.chat, turnId: ids.turn };
const edit = { ...turn, editId: "e2" };

const malformedEnvelopes = [
  { type: "mirror.since", seq: 1 },
  { v: 2, type: "mirror.since", seq: 1 },
  { v: 1, type: "nonsense" },
  "mirror.since",
];

testExamples("runtime to server message", runtimeToServerMessageSchema, {
  accepts: runtimeToServerMessages,
  rejects: [
    ...malformedEnvelopes,
    {
      v: 1,
      type: "file.changed",
      path: "/etc/passwd",
      baseVersion: 1,
      content: "",
    },
    {
      v: 1,
      type: "file.changed",
      path: "a/../../b.md",
      baseVersion: 1,
      content: "",
    },
    {
      v: 1,
      type: "file.changed",
      path: "a.md",
      baseVersion: 1,
      content: "",
      sessionId: "s-1",
    },
    { v: 1, type: "mirror.since", seq: -1, epoch: null },
    { v: 1, type: "mirror.since", seq: 3 },
    { v: 1, type: "mirror.since", seq: 3, epoch: "../seq" },
    { v: 1, type: "runtime.hello", runtimeId: "mac", name: "MacBook" },
    { v: 1, type: "runtime.hello", runtimeId: "mac", status: runtimeStatus },
    { ...turn, type: "turn.event", event: { type: "text", text: "Hi" } },
    {
      ...turn,
      type: "turn.event",
      event: { type: "permission.answered", requestId: "p1" },
    },
    {
      ...turn,
      type: "turn.ended",
      result: { kind: "finished", stopReason: "bored" },
    },
    { ...edit, type: "edit.start", path: "Roadmap.md" },
    { ...edit, type: "edit.start", path: "a.md", find: "", mode: "after" },
    { ...edit, type: "edit.chunk", delta: "" },
    { ...edit, type: "edit.end", closedBy: "boredom" },
    { ...turn, type: "edit.target", editId: "e1", path: "Roadmap.md" },
    {
      ...turn,
      type: "tool.call",
      requestId: "c1",
      name: "",
      input: {},
    },
    {
      ...turn,
      type: "tool.call",
      requestId: "c1",
      name: "comment",
      input: "go",
    },
    {
      v: 1,
      type: "agent.signInStep",
      agent: "claude-code",
      step: { kind: "done" },
    },
  ],
});

testExamples("server to runtime message", serverToRuntimeMessageSchema, {
  accepts: serverToRuntimeMessages,
  rejects: [
    ...malformedEnvelopes,
    {
      ...turn,
      type: "turn.start",
      agent: agentChoice,
      startedBy: { userId: "ana", name: "Ana" },
      role: "admin",
      input: { kind: "job", job: "digest" },
      resume: null,
    },
    {
      ...turn,
      type: "turn.start",
      agent: agentChoice,
      startedBy: { userId: "ana", name: "Ana" },
      role: "editor",
      input: { kind: "message", text: "Go", page: null, selection: null },
    },
    {
      ...turn,
      type: "turn.start",
      agent: agentChoice,
      startedBy: "ana",
      role: "editor",
      input: { kind: "message", text: "Go", page: null, selection: null },
      resume: null,
    },
    {
      ...turn,
      type: "turn.start",
      agent: agentChoice,
      startedBy: { userId: "ana", name: "Ana" },
      role: "editor",
      input: { kind: "message", text: "Go", page: null, selection: null },
      resume: null,
      pages: ["Roadmap.md"],
    },
    {
      v: 1,
      type: "places.show",
      requestId: "r1",
      request: { chatId: null, pages: [], change: null },
    },
    {
      v: 1,
      type: "file.result",
      path: "Roadmap.md",
      by: null,
      result: { kind: "applied", version: 1 },
    },
    { ...edit, type: "edit.refused" },
    {
      ...turn,
      type: "tool.result",
      requestId: "c1",
      text: "Done.",
    },
    { ...turn, type: "tool.result", requestId: "c1", text: "", isError: true },
    { v: 1, type: "mirror.caughtUp", seq: 3 },
    { v: 1, type: "mirror.drop" },
    { v: 1, type: "mirror.drop", mirror: "" },
    {
      v: 1,
      type: "mirror.caughtUp",
      seq: 3,
      epoch: "1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
      paths: ["../outside.md"],
    },
    {
      v: 1,
      type: "file.listed",
      seq: 4,
      path: "big.bin",
      size: -1,
      sha256: "a".repeat(64),
    },
    {
      v: 1,
      type: "file.listed",
      seq: 4,
      path: "big.bin",
      size: 1,
      sha256: "nope",
    },
    { v: 1, type: "agent.signInSecret", agent: "codex", secret: "sk-plain" },
    { v: 1, type: "agent.signInSecret", agent: "codex", sealed },
    { v: 1, type: "agent.signIn", agent: "Claude Code", methodId: "login" },
  ],
});
