import assert from "node:assert/strict";
import { test } from "node:test";
import { clientMessageSchema } from "./clientMessage";
import { serverMessageSchema } from "./serverMessage";
import {
  runtimeToServerMessageSchema,
  serverToRuntimeMessageSchema,
} from "./runtimeMessage";
import { ids, testExamples, typesOf } from "../testing/examples";

const step = { stepType: "replace", from: 3, to: 3, slice: { content: [] } };

const clientMessages = [
  {
    v: 1,
    type: "workspace.join",
    workspaceId: ids.workspace,
    clientId: "tab-1",
  },
  { v: 1, type: "page.subscribe", pageId: ids.page },
  { v: 1, type: "page.subscribe", pageId: ids.page, version: 7 },
  {
    v: 1,
    type: "page.create",
    pageId: ids.page,
    parent: "Roadmap.md",
    title: "Q2 plan",
  },
  { v: 1, type: "page.create", pageId: ids.page, parent: null, title: "Hi" },
  { v: 1, type: "page.rename", path: "Roadmap.md", title: "Plan: 2027" },
  { v: 1, type: "page.move", path: "Roadmap.md", parent: "Research", index: 0 },
  { v: 1, type: "page.move", path: "notes.txt", parent: null, index: 3 },
  { v: 1, type: "page.trash", path: "Roadmap.md" },
  { v: 1, type: "trash.list" },
  { v: 1, type: "favorite.set", pageId: ids.page, favorite: true },
  { v: 1, type: "trash.restore", trashId: ids.thread },
  { v: 1, type: "search.query", query: "march" },
  { v: 1, type: "history.list", pageId: ids.page },
  { v: 1, type: "history.read", pageId: ids.page, entryId: "h1" },
  { v: 1, type: "history.restore", pageId: ids.page, entryId: "h1" },
  { v: 1, type: "page.unsubscribe", pageId: ids.page },
  {
    v: 1,
    type: "page.steps",
    pageId: ids.page,
    version: 4,
    clientId: "tab-1",
    steps: [step],
  },
  {
    v: 1,
    type: "presence.update",
    pageId: ids.page,
    selection: { anchor: 3, head: 9 },
  },
  { v: 1, type: "presence.update", pageId: ids.page, selection: null },
  {
    v: 1,
    type: "chat.send",
    chatId: ids.chat,
    text: "Draft the intro",
    agent: "claude-code",
  },
  {
    v: 1,
    type: "permission.answer",
    chatId: ids.chat,
    requestId: "p1",
    optionId: "allow",
  },
  {
    v: 1,
    type: "question.answer",
    chatId: ids.chat,
    questionId: "q1",
    answer: "Q2",
  },
];

const entry = {
  path: "Roadmap.md",
  id: ids.page,
  title: "Roadmap",
  kind: "page",
};

const historyEntry = { id: "h1", at: ids.at, by: "ana", kind: "turn" };

const serverMessages = [
  {
    v: 1,
    type: "workspaces.listed",
    workspaces: [{ id: ids.workspace, name: "Team notes" }],
  },
  {
    v: 1,
    type: "workspace.joined",
    workspaceId: ids.workspace,
    name: "Team notes",
    seq: 10,
    tree: [
      entry,
      { path: "Research", id: null, title: "Research", kind: "page" },
    ],
  },
  {
    v: 1,
    type: "tree.changed",
    seq: 11,
    changes: [
      { kind: "upserted", entry: { ...entry, icon: "🗺️" } },
      { kind: "removed", path: "Old.md" },
      { kind: "ordered", folder: "", names: ["Roadmap.md", "Research"] },
      { kind: "ordered", folder: "Research", names: [] },
    ],
  },
  {
    v: 1,
    type: "presence.changed",
    pageId: ids.page,
    peers: [
      {
        clientId: "tab-2",
        name: "Ana",
        color: "#5b82a6",
        agent: false,
        selection: null,
      },
    ],
  },
  {
    v: 1,
    type: "page.snapshot",
    pageId: ids.page,
    version: 4,
    doc: { type: "doc", content: [{ type: "paragraph" }] },
  },
  {
    v: 1,
    type: "page.steps",
    pageId: ids.page,
    version: 5,
    clientId: "tab-1",
    steps: [step],
  },
  {
    v: 1,
    type: "chat.event",
    chatId: ids.chat,
    event: { type: "text.delta", turnId: ids.turn, at: ids.at, delta: "Hi" },
  },
  { v: 1, type: "threads.changed", pageId: ids.page, threads: [] },
  {
    v: 1,
    type: "runtime.changed",
    runtime: {
      id: "mac",
      name: "MacBook",
      owner: "ana",
      online: true,
      agents: [
        { id: "claude-code", state: "ready" },
        { id: "codex", state: "needs-sign-in" },
      ],
    },
  },
  { v: 1, type: "history.added", pageId: ids.page, entry: historyEntry },
  {
    v: 1,
    type: "history.listed",
    pageId: ids.page,
    entries: [historyEntry],
  },
  {
    v: 1,
    type: "history.version",
    pageId: ids.page,
    entryId: "h1",
    doc: { type: "doc", content: [{ type: "paragraph" }] },
  },
  {
    v: 1,
    type: "page.conflicts",
    pageId: ids.page,
    version: 9,
    conflicts: [{ ours: { from: 0, to: 7 }, theirs: { from: 7, to: 15 } }],
  },
  { v: 1, type: "favorites.changed", pageIds: [ids.page] },
  { v: 1, type: "favorites.changed", pageIds: [] },
  {
    v: 1,
    type: "trash.listed",
    items: [{ id: ids.thread, path: "Old.md", title: "Old", at: ids.at }],
  },
  {
    v: 1,
    type: "search.results",
    query: "march",
    results: [
      {
        path: "Roadmap.md",
        pageId: ids.page,
        title: "Roadmap",
        snippet: "ship in March",
      },
    ],
  },
  { v: 1, type: "error", code: "forbidden", message: "Viewers cannot edit" },
  {
    v: 1,
    type: "error",
    code: "not-subscribed",
    message: "Open the page again",
    request: "page.steps",
    pageId: ids.page,
  },
  {
    v: 1,
    type: "page.gone",
    pageId: ids.page,
    title: "Roadmap",
    reason: "deleted",
    keptInTrash: true,
  },
];

const runtimeMessages = [
  {
    v: 1,
    type: "runtime.hello",
    runtimeId: "mac",
    name: "MacBook",
    agents: [{ id: "gemini", state: "off" }],
  },
  { v: 1, type: "mirror.since", seq: 120 },
  {
    v: 1,
    type: "file.changed",
    path: "Roadmap.md",
    baseVersion: 4,
    content: "# Roadmap\n",
    sessionId: "s-1",
  },
  {
    v: 1,
    type: "file.changed",
    path: "notes.txt",
    baseVersion: null,
    content: "",
  },
  { v: 1, type: "file.removed", path: "notes.txt" },
  { v: 1, type: "file.moved", from: "A.md", to: "Archive/A.md" },
  {
    v: 1,
    type: "chat.event",
    chatId: ids.chat,
    event: {
      type: "turn.finished",
      turnId: ids.turn,
      at: ids.at,
      stopReason: "end_turn",
    },
  },
];

const serverToRuntime = [
  {
    v: 1,
    type: "turn.start",
    chatId: ids.chat,
    turnId: ids.turn,
    agent: "claude-code",
    startedBy: "ana",
    role: "editor",
    trigger: { kind: "message", text: "Go" },
  },
  { v: 1, type: "turn.cancel", chatId: ids.chat, turnId: ids.turn },
  {
    v: 1,
    type: "file.update",
    seq: 121,
    path: "Roadmap.md",
    content: "# Roadmap\n",
    version: 5,
  },
  {
    v: 1,
    type: "file.update",
    seq: 122,
    path: "gone.md",
    content: null,
    version: null,
  },
  { v: 1, type: "mirror.caughtUp", seq: 122 },
  {
    v: 1,
    type: "permission.answer",
    chatId: ids.chat,
    requestId: "p1",
    optionId: null,
  },
  {
    v: 1,
    type: "question.answer",
    chatId: ids.chat,
    questionId: "q1",
    answer: "yes",
  },
];

const malformedEnvelopes = [
  { type: "workspace.join", workspaceId: ids.workspace },
  { v: 2, type: "workspace.join", workspaceId: ids.workspace },
  { v: 1, type: "nonsense" },
  "workspace.join",
];

testExamples("client message", clientMessageSchema, {
  accepts: clientMessages,
  rejects: [
    ...malformedEnvelopes,
    {
      v: 1,
      type: "page.steps",
      pageId: ids.page,
      version: 4,
      clientId: "tab-1",
      steps: [],
    },
    { v: 1, type: "page.subscribe", pageId: "Roadmap.md" },
    {
      v: 1,
      type: "chat.send",
      chatId: ids.chat,
      text: "",
      agent: "claude-code",
    },
    {
      v: 1,
      type: "chat.send",
      chatId: ids.chat,
      text: "Hi",
      agent: "Claude Code",
    },
    {
      v: 1,
      type: "workspace.join",
      workspaceId: ids.workspace,
      clientId: "tab-1",
      admin: true,
    },
    { v: 1, type: "workspace.join", workspaceId: ids.workspace },
    {
      v: 1,
      type: "page.create",
      pageId: ids.page,
      parent: null,
      title: "   ",
    },
    { v: 1, type: "page.move", path: "../a.md", parent: null, index: 0 },
    { v: 1, type: "page.move", path: "a.md", parent: null, index: -1 },
    { v: 1, type: "trash.restore", trashId: "old" },
    { v: 1, type: "favorite.set", pageId: "Roadmap.md", favorite: true },
    { v: 1, type: "favorite.set", pageId: ids.page },
  ],
});

testExamples("server message", serverMessageSchema, {
  accepts: serverMessages,
  rejects: [
    ...malformedEnvelopes,
    {
      v: 1,
      type: "page.snapshot",
      pageId: ids.page,
      version: 1,
      doc: { type: "paragraph" },
    },
    { v: 1, type: "tree.changed", seq: 1, changes: [] },
    {
      v: 1,
      type: "page.steps",
      pageId: ids.page,
      version: 5,
      clientIds: ["tab-1"],
      steps: [step],
    },
    { v: 1, type: "error", code: "teapot", message: "x" },
    {
      v: 1,
      type: "tree.changed",
      seq: 1,
      changes: [{ kind: "ordered", folder: "/abs", names: [] }],
    },
    { v: 1, type: "favorites.changed", pageIds: [ids.page, ids.page] },
  ],
});

testExamples("runtime to server message", runtimeToServerMessageSchema, {
  accepts: runtimeMessages,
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
    { v: 1, type: "mirror.since", seq: -1 },
  ],
});

testExamples("server to runtime message", serverToRuntimeMessageSchema, {
  accepts: serverToRuntime,
  rejects: [
    ...malformedEnvelopes,
    {
      ...serverToRuntime[0],
      role: "admin",
    },
  ],
});

test("every socket message type has an example", () => {
  const typesOfSchema = (
    options: readonly { shape: { type: { value: string } } }[],
  ) => new Set(options.map((option) => option.shape.type.value));
  assert.deepEqual(
    new Set(typesOf(clientMessages)),
    typesOfSchema(clientMessageSchema.options),
  );
  assert.deepEqual(
    new Set(typesOf(serverMessages)),
    typesOfSchema(serverMessageSchema.options),
  );
  assert.deepEqual(
    new Set(typesOf(runtimeMessages)),
    typesOfSchema(runtimeToServerMessageSchema.options),
  );
  assert.deepEqual(
    new Set(typesOf(serverToRuntime)),
    typesOfSchema(serverToRuntimeMessageSchema.options),
  );
});
