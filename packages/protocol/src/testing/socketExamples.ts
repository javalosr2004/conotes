import { agentChoice, anchor, ids, secrets } from "./examples";
import { savedEvents } from "./chatExamples";

const chat = { v: 1, chatId: ids.chat };
const turn = { ...chat, turnId: ids.turn };

export const runtimeStatus = {
  name: "MacBook",
  local: true,
  folder: "/Users/ana/Team notes",
  permissionDefault: "ask",
  membersUnlimited: false,
  shared: false,
  maxTurns: 4,
  agents: [
    {
      id: "claude-code",
      name: "Claude Code",
      state: "ready",
      installable: true,
      custom: false,
      models: [
        { id: "opus", name: "Opus" },
        { id: "sonnet", name: "Sonnet", description: "Faster" },
      ],
      defaultModel: "opus",
      efforts: [
        { id: "low", name: "Low" },
        { id: "high", name: "High" },
      ],
    },
    {
      id: "codex",
      name: "Codex",
      state: "needs-sign-in",
      installable: true,
      custom: false,
      models: [],
      efforts: [],
      signInMethods: [{ id: "codex-api-key", name: "Use an API key" }],
      signIn: { methodId: "codex-api-key", step: { kind: "working" } },
    },
    {
      id: "my-agent",
      name: "My agent",
      state: "failed",
      message: "The command exited with code 1",
      installable: false,
      custom: true,
      models: [],
      efforts: [],
    },
  ],
};

export const runtimeSummary = {
  ...runtimeStatus,
  id: "mac",
  owner: "ana",
  online: true,
  working: 2,
  publicKey: secrets.publicKey,
};

const chatSummary = {
  id: ids.chat,
  title: "Roadmap help",
  owner: "ana",
  agent: agentChoice,
  status: "running",
  createdAt: ids.at,
  updatedAt: ids.at,
};

const threadView = {
  id: ids.thread,
  anchor,
  resolved: false,
  comments: [
    {
      id: ids.comment,
      author: { kind: "person", userId: "ana", name: "Ana" },
      body: "Is March realistic?",
      createdAt: ids.at,
      sentTo: { chatId: ids.chat, turnId: ids.turn },
    },
  ],
  range: { from: 12, to: 25 },
};

const comment = { v: 1, pageId: ids.page, threadId: ids.thread };

export const agentClientMessages = [
  { ...chat, type: "chat.create", agent: agentChoice },
  { ...chat, type: "chat.create", agent: agentChoice, title: "Research" },
  { ...chat, type: "chat.open" },
  { ...chat, type: "chat.close" },
  {
    ...turn,
    type: "chat.send",
    text: "Tighten this paragraph",
    context: { pageId: ids.page, selection: anchor },
  },
  { ...turn, type: "chat.send", text: "Hello", context: null },
  { ...turn, type: "chat.cancel" },
  { ...chat, type: "chat.rename", title: "Q2 planning" },
  { ...chat, type: "chat.delete" },
  {
    ...chat,
    type: "chat.setAgent",
    agent: { runtimeId: "mac", agent: "codex" },
  },
  { ...turn, type: "chat.undo", editId: null },
  { ...turn, type: "chat.undo", editId: "e1" },
  { ...turn, type: "edit.moveToChat", editId: "e2" },
  { ...turn, type: "permission.answer", requestId: "p1", optionId: "allow" },
  { ...turn, type: "question.answer", questionId: "q1", answer: "Q2" },
  {
    ...comment,
    type: "comment.create",
    commentId: ids.comment,
    anchor,
    body: "Is March realistic?",
    toAgent: null,
  },
  {
    ...comment,
    type: "comment.create",
    commentId: ids.comment,
    anchor,
    body: "Check the dates",
    toAgent: { agent: agentChoice },
  },
  {
    ...comment,
    type: "comment.reply",
    commentId: ids.comment,
    body: "Please fix it",
    toAgent: { agent: agentChoice },
  },
  {
    ...comment,
    type: "comment.reply",
    commentId: ids.comment,
    body: "Go on with it",
    toAgent: { chatId: ids.chat },
  },
  { ...comment, type: "thread.resolve", resolved: true },
  {
    v: 1,
    type: "runtime.configure",
    runtimeId: "mac",
    change: { kind: "agent.enable", agent: "gemini", enabled: false },
  },
  {
    v: 1,
    type: "runtime.configure",
    runtimeId: "mac",
    change: { kind: "agent.install", agent: "codex" },
  },
  {
    v: 1,
    type: "runtime.configure",
    runtimeId: "mac",
    change: {
      kind: "agent.add",
      agent: "my-agent",
      name: "My agent",
      command: ["my-agent", "--acp"],
    },
  },
  {
    v: 1,
    type: "runtime.configure",
    runtimeId: "mac",
    change: { kind: "agent.remove", agent: "my-agent" },
  },
  {
    v: 1,
    type: "runtime.configure",
    runtimeId: "mac",
    change: { kind: "permissions", permissionDefault: "allow-all" },
  },
  {
    v: 1,
    type: "runtime.configure",
    runtimeId: "mac",
    change: { kind: "handoffs", agentHandoffs: 0 },
  },
  {
    v: 1,
    type: "runtime.configure",
    runtimeId: "mac",
    change: { kind: "members", unlimited: true },
  },
];

export const agentServerMessages = [
  { v: 1, type: "chats.listed", chats: [chatSummary] },
  { v: 1, type: "chats.listed", chats: [] },
  { v: 1, type: "chat.changed", chat: { ...chatSummary, status: "idle" } },
  { ...chat, type: "chat.removed" },
  {
    ...chat,
    type: "chat.opened",
    events: [
      ...savedEvents.slice(0, 1),
      { type: "text.delta", turnId: ids.turn, at: ids.at, delta: "Wor" },
    ],
  },
  {
    ...chat,
    type: "chat.event",
    event: { type: "text.delta", turnId: ids.turn, at: ids.at, delta: "Hi" },
  },
  {
    ...turn,
    type: "undo.refused",
    editId: null,
    request: "chat.undo",
    reason: "later-edits",
    paths: ["Roadmap.md"],
  },
  {
    ...turn,
    type: "undo.refused",
    editId: null,
    request: "chat.undo",
    reason: "too-large",
    paths: ["export.csv"],
  },
  {
    v: 1,
    type: "threads.listed",
    pageId: ids.page,
    version: 7,
    threads: [threadView, { ...threadView, range: null, resolved: true }],
  },
  {
    v: 1,
    type: "thread.changed",
    pageId: ids.page,
    version: 8,
    thread: threadView,
  },
  {
    v: 1,
    type: "preview.started",
    pageId: ids.page,
    editId: "e2",
    turnId: ids.turn,
    version: 9,
    from: 40,
    to: 40,
  },
  {
    v: 1,
    type: "preview.text",
    pageId: ids.page,
    editId: "e2",
    delta: "## Q2\n",
  },
  { v: 1, type: "preview.ended", pageId: ids.page, editId: "e2" },
  { v: 1, type: "runtimes.listed", runtimes: [runtimeSummary] },
  { v: 1, type: "runtime.changed", runtime: runtimeSummary },
];
