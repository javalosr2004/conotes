import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { test } from "node:test";
import { openSealed } from "@conotes/core";
import type { ChatEvent, ServerMessage } from "@conotes/protocol";
import type { OutgoingMessage } from "../connection/messages";
import { createAgents } from "./agents";
import { openChatLimit, panelChats } from "./agentsState";

const at = "2026-12-16T10:00:00.000Z";
const agent = { runtimeId: "mac", agent: "claude-code" };

function ids(): () => string {
  let next = 0;
  return () => {
    next += 1;
    return `00000000-0000-4000-8000-${String(next).padStart(12, "0")}`;
  };
}

function harness() {
  const sent: OutgoingMessage[] = [];
  const agents = createAgents({
    send: (message) => sent.push(message),
    newId: ids(),
  });
  const receive = (message: ServerMessage): void => {
    agents.receive(message);
  };
  return { agents, sent, receive };
}

function created(): ChatEvent {
  return { type: "chat.created", at, title: "New chat", owner: "me", agent };
}

function queued(turnId: string, text: string): ChatEvent {
  return {
    type: "turn.queued",
    turnId,
    at,
    startedBy: "me",
    agent,
    trigger: { kind: "message", text, context: null },
  };
}

test("a new chat keeps the id its folders were chosen under before it was sent", () => {
  const { agents, sent } = harness();
  const draft = "6f1e2d3c-4b5a-4968-8776-655443322110";
  assert.equal(agents.start(agent, "Go", null, draft), draft);
  assert.ok(
    sent.every((message) => "chatId" in message && message.chatId === draft),
  );
});

test("what an agent offers is asked for once", () => {
  const { agents, sent } = harness();
  agents.askOptions("mac", "opencode");
  agents.askOptions("mac", "opencode");
  agents.askOptions("mac", "goose");
  assert.deepEqual(
    sent.map((message) =>
      message.type === "runtime.configure" ? message.change : null,
    ),
    [
      { kind: "agent.options", agent: "opencode" },
      { kind: "agent.options", agent: "goose" },
    ],
  );
});

test("starting a chat creates, sends and opens it, and the pending message waits for its turn", () => {
  const { agents, sent, receive } = harness();
  const chatId = agents.start(agent, "Summarize this", null);
  assert.deepEqual(
    sent.map((message) => message.type),
    ["chat.create", "chat.send", "chat.open"],
  );
  const send = sent[1];
  assert.ok(send?.type === "chat.send");
  assert.equal(agents.state.get().pending.length, 1);
  receive({ v: 1, type: "chat.opened", chatId, events: [created()] });
  assert.equal(agents.state.get().pending.length, 1, "not queued yet");
  receive({
    v: 1,
    type: "chat.event",
    chatId,
    event: queued(send.turnId, "Summarize this"),
  });
  assert.deepEqual(agents.state.get().pending, []);
  assert.equal(agents.state.get().open.get(chatId)?.turns.length, 1);
});

test("a send the server already queued is settled by the replay on chat.opened", () => {
  const { agents, sent, receive } = harness();
  const chatId = "00000000-0000-4000-8000-0000000000aa";
  agents.open(chatId);
  agents.send(chatId, "Hello", null);
  const send = sent.at(-1);
  if (send?.type !== "chat.send") throw new Error("no send");
  receive({
    v: 1,
    type: "chat.opened",
    chatId,
    events: [created(), queued(send.turnId, "Hello")],
  });
  assert.deepEqual(agents.state.get().pending, []);
});

test("after reconnecting, open chats reopen and only unconfirmed sends go again with the same turn ids", () => {
  const { agents, sent, receive } = harness();
  const chatId = "00000000-0000-4000-8000-0000000000aa";
  agents.open(chatId);
  receive({ v: 1, type: "chat.opened", chatId, events: [created()] });
  agents.send(chatId, "First", null);
  agents.send(chatId, "Second", null);
  const [first, second] = sent.filter(
    (message) => message.type === "chat.send",
  );
  if (first?.type !== "chat.send" || second?.type !== "chat.send") {
    throw new Error("no sends");
  }
  receive({
    v: 1,
    type: "chat.event",
    chatId,
    event: queued(first.turnId, "First"),
  });
  sent.length = 0;
  agents.resync();
  assert.deepEqual(sent, [
    { type: "chat.open", chatId },
    {
      type: "chat.send",
      chatId,
      turnId: second.turnId,
      text: "Second",
      context: null,
    },
  ]);
});

test("a refused send stays with its reason until retried or dismissed", () => {
  const { agents, sent, receive } = harness();
  const chatId = "00000000-0000-4000-8000-0000000000aa";
  agents.send(chatId, "Hi", null);
  const send = sent.at(-1);
  if (send?.type !== "chat.send") throw new Error("no send");
  receive({
    v: 1,
    type: "error",
    code: "forbidden",
    message: "Guests cannot start agents",
    request: "chat.send",
    id: send.turnId,
  });
  assert.equal(
    agents.state.get().pending[0]?.failed,
    "Guests cannot start agents",
  );
  agents.retry(send.turnId);
  assert.equal(agents.state.get().pending[0]?.failed, null);
  assert.equal(
    sent.filter((message) => message.type === "chat.send").length,
    2,
  );
  agents.dismiss(send.turnId);
  assert.deepEqual(agents.state.get().pending, []);
});

test("streamed deltas fold into the open chat's draft and saved text settles it", () => {
  const { agents, receive } = harness();
  const chatId = "00000000-0000-4000-8000-0000000000aa";
  const turnId = "00000000-0000-4000-8000-0000000000bb";
  agents.open(chatId);
  receive({
    v: 1,
    type: "chat.opened",
    chatId,
    events: [
      created(),
      queued(turnId, "Go"),
      { type: "turn.started", turnId, at },
      { type: "text.delta", turnId, at, delta: "Here is " },
    ],
  });
  receive({
    v: 1,
    type: "chat.event",
    chatId,
    event: { type: "text.delta", turnId, at, delta: "a reply." },
  });
  const turn = () => agents.state.get().open.get(chatId)?.turns[0];
  assert.equal(turn()?.draft, "Here is a reply.");
  receive({
    v: 1,
    type: "chat.event",
    chatId,
    event: { type: "text", turnId, at, text: "Here is " },
  });
  assert.equal(turn()?.draft, "a reply.");
  assert.deepEqual(turn()?.parts, [{ kind: "text", text: "Here is " }]);
});

test("an undo refusal is kept per turn and edit until the turn is undone", () => {
  const { agents, receive } = harness();
  const chatId = "00000000-0000-4000-8000-0000000000aa";
  const turnId = "00000000-0000-4000-8000-0000000000bb";
  agents.open(chatId);
  receive({
    v: 1,
    type: "chat.opened",
    chatId,
    events: [created(), queued(turnId, "Go")],
  });
  receive({
    v: 1,
    type: "undo.refused",
    chatId,
    turnId,
    editId: null,
    request: "chat.undo",
    reason: "later-edits",
    paths: ["Roadmap.md"],
  });
  assert.equal(agents.state.get().refusals.length, 1);
  receive({
    v: 1,
    type: "chat.event",
    chatId,
    event: { type: "turn.undone", turnId, at, editId: null, undoneBy: "me" },
  });
  assert.deepEqual(agents.state.get().refusals, []);
});

test("only the most recent chats stay open, and older ones are closed", () => {
  const { agents, sent } = harness();
  const chatIds = Array.from(
    { length: openChatLimit + 1 },
    (_, index) => `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
  );
  for (const chatId of chatIds) agents.open(chatId);
  assert.equal(agents.state.get().opened.length, openChatLimit);
  assert.deepEqual(sent.at(-1), { type: "chat.close", chatId: chatIds[0] });
  sent.length = 0;
  agents.open(chatIds[3] ?? "");
  assert.deepEqual(sent, [], "an open chat is not opened again");
});

test("sign-in answers leave the browser only sealed for that computer and request", async () => {
  const { agents, sent } = harness();
  const pair = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const publicKey = pair.publicKey
    .export({ type: "spki", format: "der" })
    .toString("base64");
  const privateKey = pair.privateKey
    .export({ type: "pkcs8", format: "der" })
    .toString("base64");
  const requestId = "8a7b6c5d-4e3f-4a2b-9c1d-0e9f8a7b6c5d";
  agents.signIn("mac", "codex", "api-key");
  await agents.answerSignIn({ id: "mac", publicKey }, "codex", requestId, {
    key: "sk-browser-only",
  });
  agents.cancelSignIn("mac", "codex");
  assert.deepEqual(
    sent.map((message) => message.type),
    ["agent.signIn", "agent.signInSecret", "agent.signInCancel"],
  );
  assert.ok(!JSON.stringify(sent).includes("sk-browser-only"));
  const secret = sent[1];
  assert.ok(secret?.type === "agent.signInSecret");
  assert.equal(secret.requestId, requestId);
  assert.equal(
    await openSealed(privateKey, "mac", requestId, secret.sealed),
    JSON.stringify({ key: "sk-browser-only" }),
  );
});

test("a mention's thread chat is known but stays out of the panel and opens nothing", () => {
  const { agents, sent, receive } = harness();
  const summary = (id: string, thread: boolean) => ({
    id: `00000000-0000-4000-8000-00000000000${id}`,
    title: thread ? "tidy this table" : "Say hello",
    owner: "me",
    agent,
    status: "running" as const,
    createdAt: at,
    updatedAt: at,
    ...(thread
      ? {
          thread: {
            pageId: "00000000-0000-4000-8000-00000000000a",
            threadId: "00000000-0000-4000-8000-0000000000e1",
          },
        }
      : {}),
  });
  const own = summary("1", false);
  receive({ v: 1, type: "chats.listed", chats: [own] });
  receive({ v: 1, type: "chat.changed", chat: summary("2", true) });
  const { chats, opened } = agents.state.get();
  assert.equal(chats.size, 2);
  assert.deepEqual(panelChats(chats), [own]);
  assert.deepEqual(opened, []);
  assert.deepEqual(sent, []);
});
