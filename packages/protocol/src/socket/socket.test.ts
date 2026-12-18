import assert from "node:assert/strict";
import { test } from "node:test";
import { clientMessageSchema } from "./clientMessage";
import { serverMessageSchema } from "./serverMessage";
import {
  runtimeToServerMessageSchema,
  serverToRuntimeMessageSchema,
} from "./runtimeMessage";
import {
  ids,
  testExamples,
  typesOf,
  typesOfOptions,
} from "../testing/examples";
import {
  agentClientMessages,
  agentServerMessages,
} from "../testing/socketExamples";
import {
  teamClientMessages,
  teamServerMessages,
} from "../testing/teamExamples";
import { jobClientMessages, jobServerMessages } from "../testing/jobExamples";
import {
  runtimeToServerMessages,
  serverToRuntimeMessages,
} from "../testing/runtimeExamples";
import {
  placeClientMessages,
  placeServerMessages,
} from "../testing/placeExamples";
import {
  inboxClientMessages,
  inboxRejects,
  inboxServerMessages,
} from "../testing/inboxExamples";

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
  {
    v: 1,
    type: "page.fromTemplate",
    pageId: ids.page,
    template: "Templates/Meeting notes.md",
    parent: null,
    timeZone: "Europe/Berlin",
  },
  {
    v: 1,
    type: "page.fromTemplate",
    pageId: ids.page,
    template: "Templates/Spec.md",
    parent: "Roadmap.md",
    timeZone: null,
  },
  {
    v: 1,
    type: "page.saveAsTemplate",
    pageId: ids.page,
    path: "Roadmap.md",
  },
  { v: 1, type: "page.rename", path: "Roadmap.md", title: "Plan: 2027" },
  { v: 1, type: "page.setIcon", path: "Roadmap.md", icon: "🚀" },
  { v: 1, type: "page.setIcon", path: "Roadmap.md", icon: null },
  { v: 1, type: "page.move", path: "Roadmap.md", parent: "Research", index: 0 },
  { v: 1, type: "page.move", path: "notes.txt", parent: null, index: 3 },
  { v: 1, type: "page.trash", path: "Roadmap.md" },
  { v: 1, type: "trash.list" },
  { v: 1, type: "favorite.set", pageId: ids.page, favorite: true },
  { v: 1, type: "trash.restore", trashId: ids.thread },
  {
    v: 1,
    type: "storage.request",
    id: ids.page,
    path: "board.html",
    operation: { op: "read" },
  },
  { v: 1, type: "search.query", query: "march" },
  { v: 1, type: "history.list", pageId: ids.page },
  { v: 1, type: "history.read", pageId: ids.page, entryId: "h1" },
  { v: 1, type: "history.restore", pageId: ids.page, entryId: "h1" },
  { v: 1, type: "mention.send", pageId: ids.page, mentionId: "a1b2c3d4e5f6" },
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
    version: 4,
    selection: { anchor: 3, head: 9 },
  },
  {
    v: 1,
    type: "presence.update",
    pageId: ids.page,
    version: 0,
    selection: null,
  },
  ...agentClientMessages,
  ...teamClientMessages,
  ...jobClientMessages,
  ...placeClientMessages,
  ...inboxClientMessages,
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
    workspaces: [
      {
        id: ids.workspace,
        name: "Team notes",
        private: false,
        filesRoot: `/files/${ids.workspace}/`,
      },
    ],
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
      {
        clientId: "agent-1",
        name: "Claude Code",
        color: "#a8844c",
        agent: true,
        turnId: ids.turn,
        selection: { anchor: 40, head: 40 },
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
    type: "page.steps",
    pageId: ids.page,
    version: 6,
    clientId: "agent-1",
    steps: [step],
    turnId: ids.turn,
    editId: "e1",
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
    type: "storage.result",
    id: ids.page,
    result: { json: "{}" },
  },
  {
    v: 1,
    type: "plugins.changed",
    scope: "list",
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
    type: "error",
    code: "forbidden",
    message: "Only the person who started the turn can answer",
    request: "permission.answer",
    id: "p1",
  },
  {
    v: 1,
    type: "page.gone",
    pageId: ids.page,
    title: "Roadmap",
    reason: "deleted",
    keptInTrash: true,
  },
  {
    v: 1,
    type: "page.links",
    pageId: ids.page,
    links: [{ pageId: ids.page, snippet: "See the roadmap for dates." }],
  },
  ...agentServerMessages,
  ...teamServerMessages,
  ...jobServerMessages,
  ...placeServerMessages,
  ...inboxServerMessages,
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
      type: "presence.update",
      pageId: ids.page,
      selection: { anchor: 3, head: 9 },
    },
    {
      v: 1,
      type: "workspace.join",
      workspaceId: ids.workspace,
      clientId: "tab-1",
      admin: true,
    },
    { v: 1, type: "workspace.join", workspaceId: ids.workspace },
    ...["conotes", "disk", "agent:turn-1"].map((clientId) => ({
      v: 1,
      type: "workspace.join",
      workspaceId: ids.workspace,
      clientId,
    })),
    {
      v: 1,
      type: "page.create",
      pageId: ids.page,
      parent: null,
      title: "   ",
    },
    {
      v: 1,
      type: "page.fromTemplate",
      pageId: ids.page,
      template: "../Spec.md",
      parent: null,
      timeZone: null,
    },
    {
      v: 1,
      type: "page.fromTemplate",
      pageId: ids.page,
      template: "Templates/Spec.md",
      parent: null,
      timeZone: "../etc",
    },
    { v: 1, type: "page.saveAsTemplate", path: "Roadmap.md" },
    { v: 1, type: "page.move", path: "../a.md", parent: null, index: 0 },
    { v: 1, type: "page.move", path: "a.md", parent: null, index: -1 },
    { v: 1, type: "trash.restore", trashId: "old" },
    { v: 1, type: "favorite.set", pageId: "Roadmap.md", favorite: true },
    { v: 1, type: "favorite.set", pageId: ids.page },
    ...inboxRejects.slice(0, 1),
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
    ...inboxRejects.slice(1),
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

test("every socket message type has an example", () => {
  assert.deepEqual(
    new Set(typesOf(clientMessages)),
    typesOfOptions(clientMessageSchema.options),
  );
  assert.deepEqual(
    new Set(typesOf(serverMessages)),
    typesOfOptions(serverMessageSchema.options),
  );
  assert.deepEqual(
    new Set(typesOf(runtimeToServerMessages)),
    typesOfOptions(runtimeToServerMessageSchema.options),
  );
  assert.deepEqual(
    new Set(typesOf(serverToRuntimeMessages)),
    typesOfOptions(serverToRuntimeMessageSchema.options),
  );
});
