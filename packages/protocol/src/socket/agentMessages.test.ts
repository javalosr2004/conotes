import { clientMessageSchema } from "./clientMessage";
import { serverMessageSchema } from "./serverMessage";
import { agentChoice, anchor, ids, testExamples } from "../testing/examples";
import {
  agentClientMessages,
  agentServerMessages,
  runtimeSummary,
} from "../testing/socketExamples";

const chat = { v: 1, chatId: ids.chat };
const turn = { ...chat, turnId: ids.turn };
const comment = { v: 1, pageId: ids.page, threadId: ids.thread };

testExamples("chat, comment and computer client message", clientMessageSchema, {
  accepts: agentClientMessages,
  rejects: [
    { ...chat, type: "chat.create" },
    { ...chat, type: "chat.create", agent: { agent: "claude-code" } },
    { ...chat, type: "chat.create", agent: agentChoice, title: " " },
    { ...chat, type: "chat.open", chatId: "general" },
    { ...turn, type: "chat.send", text: "Hi" },
    { ...turn, type: "chat.send", text: "  ", context: null },
    { ...chat, type: "chat.send", text: "Hi", context: null },
    {
      ...turn,
      type: "chat.send",
      text: "Hi",
      context: null,
      agent: "claude-code",
    },
    {
      ...turn,
      type: "chat.send",
      text: "Hi",
      context: { pageId: ids.page, selection: { quote: "" } },
    },
    { ...turn, type: "chat.undo" },
    { ...turn, type: "edit.moveToChat", editId: null },
    { ...turn, type: "permission.answer", requestId: "p1", optionId: null },
    { ...chat, type: "permission.answer", requestId: "p1", optionId: "a" },
    { ...chat, type: "chat.rename", title: "" },
    {
      ...comment,
      type: "comment.create",
      commentId: ids.comment,
      anchor,
      body: "",
      toAgent: null,
    },
    {
      ...comment,
      type: "comment.create",
      commentId: ids.comment,
      anchor: { quote: "x", before: "b".repeat(33), after: "" },
      body: "Hi",
      toAgent: null,
    },
    {
      ...comment,
      type: "comment.reply",
      commentId: ids.comment,
      body: "Hi",
      toAgent: { kind: "new", agent: agentChoice },
    },
    { ...comment, type: "comment.reply", commentId: ids.comment, body: "Hi" },
    { ...comment, type: "thread.resolve" },
    {
      v: 1,
      type: "runtime.configure",
      runtimeId: "mac",
      change: { kind: "agent.add", agent: "x", name: "X", command: [] },
    },
    {
      v: 1,
      type: "runtime.configure",
      runtimeId: "mac",
      change: { kind: "permissions", permissionDefault: "yolo" },
    },
    ...[-1, 51, 2.5].map((agentHandoffs) => ({
      v: 1,
      type: "runtime.configure",
      runtimeId: "mac",
      change: { kind: "handoffs", agentHandoffs },
    })),
  ],
});

testExamples("chat, comment and computer server message", serverMessageSchema, {
  accepts: agentServerMessages,
  rejects: [
    { v: 1, type: "chat.opened", chatId: ids.chat },
    {
      v: 1,
      type: "chat.opened",
      chatId: ids.chat,
      events: [{ type: "text", text: "x" }],
    },
    {
      ...turn,
      type: "undo.refused",
      editId: null,
      request: "chat.undo",
      reason: "felt like it",
      paths: [],
    },
    { v: 1, type: "threads.listed", pageId: ids.page, threads: [] },
    {
      v: 1,
      type: "preview.text",
      pageId: ids.page,
      editId: "e2",
      delta: "",
    },
    {
      v: 1,
      type: "runtimes.listed",
      runtimes: [{ ...runtimeSummary, online: undefined }],
    },
    {
      v: 1,
      type: "runtime.changed",
      runtime: {
        ...runtimeSummary,
        agents: [...runtimeSummary.agents, ...runtimeSummary.agents],
      },
    },
    {
      v: 1,
      type: "runtime.changed",
      runtime: { ...runtimeSummary, maxTurns: 0 },
    },
  ],
});
