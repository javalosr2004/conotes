import { workspaceFileSchema } from "./workspaceFile";
import { orderFileSchema } from "./orderFile";
import { writtenFileSchema } from "./writtenFile";
import { threadsFileSchema } from "./threadsFile";
import { logLineSchema } from "./logLine";
import { historyIndexSchema } from "./historyIndex";
import { trashItemSchema } from "./trashItem";
import { turnChangesFileSchema } from "./turnChangesFile";
import { favoritesFileSchema } from "./favoritesFile";
import {
  runtimeKeyFileSchema,
  runtimeSettingsFileSchema,
} from "./runtimeSettingsFile";
import { connectionsFileSchema, mirrorStateFileSchema } from "./mirrorFiles";
import { ids, secrets, testExamples } from "../testing/examples";

testExamples("workspace.json", workspaceFileSchema, {
  accepts: [
    { id: ids.workspace, name: "Team notes", formatVersion: 1 },
    { id: ids.workspace, name: "Team notes", formatVersion: 2 },
  ],
  rejects: [
    { id: "not-a-uuid", name: "Team notes", formatVersion: 1 },
    { id: ids.workspace, name: "  ", formatVersion: 1 },
    { id: ids.workspace, name: "Team notes", formatVersion: 3 },
    { id: ids.workspace, name: "Team notes", formatVersion: 1, extra: true },
    null,
  ],
});

testExamples("order.json", orderFileSchema, {
  accepts: [
    {},
    { "": ["Welcome.md", "Roadmap.md", "Research"], Roadmap: ["Q1 plan.md"] },
    { "Research/Sources": [] },
  ],
  rejects: [
    { "": ["Roadmap/Q1 plan.md"] },
    { "": ["Welcome.md", "Welcome.md"] },
    { "../outside": ["a.md"] },
    { "/absolute": ["a.md"] },
    { "": "Welcome.md" },
  ],
});

const hash = "a".repeat(64);

testExamples("written.json", writtenFileSchema, {
  accepts: [{}, { [ids.page]: { hash, version: 12 } }],
  rejects: [
    { [ids.page]: { hash: "abc", version: 1 } },
    { [ids.page]: { hash, version: -1 } },
    { [ids.page]: { hash, version: 1.5 } },
    { "Welcome.md": { hash, version: 1 } },
  ],
});

const personComment = {
  id: ids.comment,
  author: { kind: "person", userId: "ana", name: "Ana" },
  body: "Is March realistic?",
  createdAt: ids.at,
};

const thread = {
  id: ids.thread,
  anchor: { quote: "ship in March", before: "We plan to ", after: "." },
  resolved: false,
  comments: [
    personComment,
    {
      id: "3c4d5e6f-7a8b-4c9d-8e1f-2a3b4c5d6e7f",
      author: {
        kind: "agent",
        agent: "claude-code",
        onBehalfOf: "ana",
        name: "Claude Code",
      },
      body: "The plan has slack in week 3.",
      createdAt: ids.at,
    },
  ],
};

const sentComment = {
  ...personComment,
  sentTo: { chatId: ids.chat, turnId: ids.turn },
};

testExamples("threads file", threadsFileSchema, {
  accepts: [
    { threads: [] },
    { threads: [thread] },
    { threads: [{ ...thread, comments: [sentComment] }] },
  ],
  rejects: [
    { threads: [{ ...thread, comments: [] }] },
    { threads: [{ ...thread, anchor: { quote: "", before: "", after: "" } }] },
    {
      threads: [
        {
          ...thread,
          anchor: { quote: "x", before: "b".repeat(33), after: "" },
        },
      ],
    },
    {
      threads: [
        {
          ...thread,
          comments: [{ ...personComment, author: { kind: "bot" } }],
        },
      ],
    },
    {
      threads: [
        {
          ...thread,
          comments: [{ ...sentComment, sentTo: { chatId: ids.chat } }],
        },
      ],
    },
    [],
  ],
});

testExamples("log line", logLineSchema, {
  accepts: [
    {
      version: 0,
      clientId: "tab-1",
      userId: "ana",
      steps: [{ stepType: "replace", from: 1, to: 1 }],
    },
    {
      version: 41,
      clientId: "runtime-mac",
      userId: "ana",
      turnId: ids.turn,
      steps: [
        { stepType: "addMark", from: 1, to: 4, mark: { type: "strong" } },
      ],
    },
  ],
  rejects: [
    { version: 1, clientId: "tab-1", userId: "ana", steps: [] },
    { version: 1, clientId: "tab-1", userId: "ana", steps: [{ from: 1 }] },
    {
      version: -1,
      clientId: "tab-1",
      userId: "ana",
      steps: [{ stepType: "x" }],
    },
    { version: 1, clientId: "", userId: "ana", steps: [{ stepType: "x" }] },
  ],
});

testExamples("history index", historyIndexSchema, {
  accepts: [
    { entries: [] },
    {
      entries: [
        { id: "h1", at: ids.at, by: "ana", kind: "snapshot", version: 12 },
        {
          id: "h2",
          at: ids.at,
          by: "ana",
          kind: "turn",
          turn: { chatId: ids.chat, turnId: ids.turn },
          version: 14,
        },
      ],
    },
  ],
  rejects: [
    { entries: [{ id: "h1", at: ids.at, by: "ana", kind: "snapshot" }] },
    { entries: [{ id: "", at: ids.at, by: "ana", kind: "turn", version: 1 }] },
    [],
  ],
});

testExamples("turn changes", turnChangesFileSchema, {
  accepts: [
    { pages: [], files: [], edits: [] },
    {
      pages: [
        {
          pageId: ids.page,
          path: "Roadmap.md",
          before: "## Q1\n",
          after: "## Q1\n\nShip.\n",
          tangled: false,
        },
      ],
      files: [{ path: "chart.svg", before: null, after: "<svg/>" }],
      edits: [
        {
          editId: "edit-1",
          pages: [],
          files: [{ path: "chart.svg", before: null, after: "<svg/>" }],
          text: "<svg/>",
        },
      ],
    },
    {
      pages: [],
      files: [],
      tooLarge: ["export.csv"],
      edits: [{ editId: "edit-1", pages: [], files: [], text: null }],
    },
  ],
  rejects: [
    { pages: [], files: [] },
    {
      pages: [{ pageId: "x", path: "a.md", before: "", after: "" }],
      files: [],
      edits: [],
    },
    {
      pages: [],
      files: [{ path: "../out", before: null, after: "" }],
      edits: [],
    },
    { pages: [], files: [], tooLarge: ["../out"], edits: [] },
  ],
});

testExamples("trash item", trashItemSchema, {
  accepts: [{ path: "Roadmap.md", title: "Roadmap", at: ids.at }],
  rejects: [
    { path: "../Roadmap.md", title: "Roadmap", at: ids.at },
    { path: "Roadmap.md", title: "Roadmap" },
  ],
});

testExamples("favorites.json", favoritesFileSchema, {
  accepts: [[], [ids.page, ids.chat]],
  rejects: [[ids.page, ids.page], ["Welcome.md"], { [ids.page]: true }, null],
});

const settings = {
  id: "mac",
  name: "MacBook",
  permissionDefault: "ask",
  maxTurns: 4,
  disabled: ["gemini"],
  custom: [{ id: "my-agent", name: "My agent", command: ["my-agent", "acp"] }],
};

testExamples("runtime.json", runtimeSettingsFileSchema, {
  accepts: [
    settings,
    { ...settings, disabled: [], custom: [] },
    { ...settings, membersUnlimited: true },
    {
      ...settings,
      servers: {
        "https://team.example": {
          permissionDefault: "allow-all",
          membersUnlimited: true,
          shared: true,
        },
      },
    },
  ],
  rejects: [
    { ...settings, permissionDefault: "never" },
    {
      ...settings,
      servers: { "https://team.example": { shared: true } },
    },
    { ...settings, maxTurns: 0 },
    { ...settings, custom: [{ id: "My Agent", name: "x", command: ["x"] }] },
    { ...settings, custom: [{ id: "x", name: "x", command: [] }] },
    { ...settings, secret: "key" },
  ],
});

testExamples("runtime-key.json", runtimeKeyFileSchema, {
  accepts: [{ publicKey: secrets.publicKey, privateKey: secrets.publicKey }],
  rejects: [
    { publicKey: secrets.publicKey },
    { publicKey: "not base64!", privateKey: secrets.publicKey },
    { publicKey: secrets.publicKey, privateKey: "", token: secrets.token },
  ],
});

const connection = {
  server: "https://team.example",
  runtimeId: "6c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f",
  token: secrets.token,
  workspaceId: ids.workspace,
  workspaceName: "Team notes",
  owner: "Ana",
  publicKey: secrets.publicKey,
  privateKey: secrets.publicKey,
};

testExamples("connections.json", connectionsFileSchema, {
  accepts: [{}, { "https://team.example": connection }],
  rejects: [
    { "https://team.example": { ...connection, token: "short" } },
    { "https://team.example": { ...connection, server: "ftp://team" } },
  ],
});

testExamples("mirror state", mirrorStateFileSchema, {
  accepts: [
    { seq: 0, files: {}, listed: {} },
    {
      seq: 42,
      files: {
        "Roadmap.md": { hash, version: 3 },
        "a.png": { hash, version: null },
      },
      listed: { "video.mp4": { size: 30_000_000, sha256: hash } },
    },
  ],
  rejects: [
    { seq: -1, files: {}, listed: {} },
    { seq: 1, files: { "../out.md": { hash, version: 1 } }, listed: {} },
    { seq: 1, files: {} },
  ],
});
