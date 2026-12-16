import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { appendFile, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { foldChat } from "@conotes/core";
import { savedChatEventSchema } from "@conotes/protocol";
import { fakeScenarios } from "@conotes/runtime";
import {
  Tab,
  copyAsCrashed,
  gate,
  makePlace,
  newChat,
  passGate,
  sendMessage,
  serveAgents,
  turnEnded,
  turnOf,
  turnReaches,
} from "./testing/agentTabs";

const gated = {
  scenario: {
    steps: [
      { type: "text" as const, text: "Thinking. " },
      gate("gate-1"),
      { type: "text" as const, text: "Done." },
    ],
  },
};

async function savedEvents(folder: string, chatId: string): Promise<unknown[]> {
  const text = await readFile(
    join(folder, ".conotes", "chats", `${chatId}.jsonl`),
    "utf8",
  );
  return text
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => savedChatEventSchema.parse(JSON.parse(line)));
}

test("two chats run at once and each saves only its saved events", async () => {
  const place = await makePlace();
  const server = await serveAgents(place, { gated });
  const tab = await Tab.open(server);
  const first = await newChat(tab, server, "gated");
  const second = await newChat(tab, server, "gated");
  const firstTurn = sendMessage(tab, first, "First question");
  const secondTurn = sendMessage(tab, second, "Second question");
  for (const chatId of [first, second]) {
    await tab.wait(
      "chat.changed",
      (message) =>
        message.chat.id === chatId && message.chat.status === "asking",
    );
  }
  await tab.wait("runtime.changed", (message) => message.runtime.working === 2);
  await passGate(tab, first, firstTurn);
  await passGate(tab, second, secondTurn);
  for (const [chatId, turnId] of [
    [first, firstTurn],
    [second, secondTurn],
  ] as const) {
    const turn = await turnEnded(tab, chatId, turnId);
    assert.equal(turn.status, "finished");
    assert.deepEqual(
      turn.parts.flatMap((part) => (part.kind === "text" ? [part.text] : [])),
      ["Thinking. ", "Done."],
    );
    const saved = await savedEvents(place.folder, chatId);
    assert.ok(
      saved.every((event) => !JSON.stringify(event).includes("text.delta")),
    );
    assert.deepEqual(
      foldChat(chatId, savedChatEventSchema.array().parse(saved)).turns[0]
        ?.parts,
      turn.parts,
    );
  }
  assert.equal(tab.chat(first).title, "First question");
  await server.close();
});

test("a permission is asked, checked and answered from the tab", async () => {
  const place = await makePlace();
  const server = await serveAgents(place, {
    asker: { scenario: fakeScenarios.permission },
  });
  const tab = await Tab.open(server);
  const chatId = await newChat(tab, server, "asker");
  const turnId = sendMessage(tab, chatId);
  await tab.wait(
    "chat.changed",
    (message) => message.chat.id === chatId && message.chat.status === "asking",
  );
  const asked = turnOf(tab, chatId, turnId).parts.flatMap((part) =>
    part.kind === "permission" ? [part] : [],
  );
  assert.deepEqual(
    asked.map((part) => part.stepId),
    ["edit-1"],
  );
  tab.send({
    type: "permission.answer",
    chatId,
    turnId,
    requestId: asked[0]?.requestId ?? "",
    optionId: "maybe",
  });
  const refused = await tab.wait(
    "error",
    (message) => message.request === "permission.answer",
  );
  assert.equal(refused.code, "bad-message");
  await passGate(tab, chatId, turnId);
  const turn = await turnEnded(tab, chatId, turnId);
  assert.equal(turn.stopReason, "end_turn");
  assert.deepEqual(
    turn.parts.map((part) =>
      part.kind === "permission"
        ? [part.kind, part.status, part.answeredBy]
        : [part.kind],
    ),
    [["step"], ["edit"], ["permission", "answered", "local"], ["text"]],
  );
  await server.close();
});

test("a comment sent to an agent before any session exists starts a chat", async () => {
  const place = await makePlace();
  const server = await serveAgents(place, { commenter: gated });
  const tab = await Tab.open(server);
  const pageId = await tab.subscribe("Roadmap.md");
  const chatId = randomUUID();
  const threadId = randomUUID();
  const commentId = randomUUID();
  const create = {
    type: "comment.create",
    pageId,
    threadId,
    commentId,
    anchor: { quote: "Ship the editor.", before: "Q1\n", after: "" },
    body: "Is this still the plan?\nIt looks old.",
    toAgent: {
      kind: "new",
      chatId,
      agent: { runtimeId: server.runtime.id, agent: "commenter" },
    },
  } as const;
  tab.send(create);
  const created = await tab.wait(
    "thread.changed",
    (message) => message.thread.id === threadId,
  );
  const sentTo = created.thread.comments[0]?.sentTo;
  assert.equal(sentTo?.chatId, chatId);
  assert.ok(created.thread.range !== null);
  const summary = await tab.wait(
    "chat.changed",
    (message) => message.chat.id === chatId,
  );
  assert.equal(summary.chat.title, "Is this still the plan?");
  await tab.wait(
    "chat.changed",
    (message) => message.chat.id === chatId && message.chat.status === "asking",
  );
  tab.send({ type: "chat.open", chatId });
  await tab.wait("chat.opened", (message) => message.chatId === chatId);
  const turn = turnOf(tab, chatId, sentTo.turnId);
  assert.equal(turn.trigger.kind, "comment");
  assert.equal(turn.session?.resumed, false);
  const result = await server.runtime.callTool(chatId, "comment", {
    action: "reply",
    threadId,
    body: "Yes, it ships in March.",
  });
  assert.deepEqual(result, {
    isError: false,
    text: `Done. The thread is ${threadId}.`,
  });
  const replied = await tab.wait(
    "thread.changed",
    (message) => message.thread.comments.length === 2,
  );
  assert.deepEqual(replied.thread.comments[1]?.author, {
    kind: "agent",
    agent: "commenter",
    onBehalfOf: "local",
    name: "Fake commenter",
  });
  await passGate(tab, chatId, turn.turnId);
  assert.equal((await turnEnded(tab, chatId, turn.turnId)).status, "finished");
  const seen = tab.of("thread.changed").length;
  tab.send(create);
  await tab.wait(
    "thread.changed",
    () => tab.of("thread.changed").length > seen,
  );
  assert.equal(tab.chat(chatId).turns.length, 1);
  await server.close();
});

test("a comment sent again after its chat could not be saved starts its turn", async () => {
  const place = await makePlace();
  const server = await serveAgents(place, {
    commenter: { scenario: fakeScenarios.reply },
  });
  const tab = await Tab.open(server);
  const pageId = await tab.subscribe("Roadmap.md");
  const chats = join(place.folder, ".conotes", "chats");
  await rm(chats, { recursive: true, force: true });
  await writeFile(chats, "in the way\n");
  const chatId = randomUUID();
  const create = {
    type: "comment.create",
    pageId,
    threadId: randomUUID(),
    commentId: randomUUID(),
    anchor: { quote: "Ship the editor.", before: "Q1\n", after: "" },
    body: "Tighten this line",
    toAgent: {
      kind: "new",
      chatId,
      agent: { runtimeId: server.runtime.id, agent: "commenter" },
    },
  } as const;
  tab.send(create);
  await tab.wait("error", (message) => message.request === "comment.create");
  await rm(chats);
  tab.send(create);
  const summary = await tab.wait(
    "chat.changed",
    (message) => message.chat.id === chatId,
  );
  assert.equal(summary.chat.title, "Tighten this line");
  tab.send({ type: "chat.open", chatId });
  await tab.wait("chat.opened", (message) => message.chatId === chatId);
  const turn = await tab.until(
    () => tab.chat(chatId).turns[0] ?? null,
    "the comment's turn",
  );
  assert.equal(turn.trigger.kind, "comment");
  assert.equal((await turnEnded(tab, chatId, turn.turnId)).status, "finished");
  await server.close();
});

test("a tab that reconnects mid-turn sees the same chat and the open preview", async () => {
  const place = await makePlace();
  const server = await serveAgents(place, {
    long: {
      scenario: {
        steps: [
          gate("gate-1"),
          { type: "text", text: "## Q2\n\n" },
          { type: "text", text: "- Ship comments\n" },
          gate("gate-2"),
          { type: "text", text: "Added Q2." },
        ],
      },
    },
  });
  const tab = await Tab.open(server);
  const pageId = await tab.subscribe("Roadmap.md");
  const chatId = await newChat(tab, server, "long");
  const turnId = sendMessage(tab, chatId);
  await tab.wait(
    "chat.event",
    (message) => message.event.type === "permission.asked",
  );
  await server.runtime.callTool(chatId, "edit_start", {
    path: "Roadmap.md",
    find: "Ship the editor.",
    mode: "after",
  });
  await passGate(tab, chatId, turnId);
  await tab.wait(
    "preview.text",
    (message) => message.delta === "- Ship comments\n",
  );
  const again = await Tab.open(server);
  await again.subscribe("Roadmap.md");
  const started = await again.wait(
    "preview.started",
    (message) => message.pageId === pageId,
  );
  const text = await again.wait(
    "preview.text",
    (message) => message.pageId === pageId,
  );
  assert.equal(text.delta, "## Q2\n\n- Ship comments\n");
  assert.equal(started.editId, text.editId);
  again.send({ type: "chat.open", chatId });
  await again.wait("chat.opened", (message) => message.chatId === chatId);
  assert.deepEqual(again.chat(chatId), tab.chat(chatId));
  await server.runtime.callTool(chatId, "edit_end", {});
  await passGate(tab, chatId, turnId, 2);
  await turnEnded(again, chatId, turnId);
  assert.deepEqual(again.chat(chatId), tab.chat(chatId));
  await server.close();
});

test("after a crash the chat replays, the queued turn survives and pages recover", async () => {
  const place = await makePlace();
  const long = {
    scenario: {
      steps: [
        gate("gate-1"),
        { type: "text" as const, text: "## Q2\n\n- Ship comments\n" },
        gate("gate-2"),
      ],
    },
  };
  const server = await serveAgents(place, { long }, 60_000);
  const tab = await Tab.open(server);
  await tab.subscribe("Roadmap.md");
  const chatId = await newChat(tab, server, "long");
  const running = sendMessage(tab, chatId, "First");
  await tab.wait(
    "chat.event",
    (message) => message.event.type === "permission.asked",
  );
  await server.runtime.callTool(chatId, "edit_start", {
    path: "Roadmap.md",
    find: "Ship the editor.",
    mode: "after",
  });
  await passGate(tab, chatId, running);
  await tab.wait("preview.text");
  await server.runtime.callTool(chatId, "edit_end", {});
  await tab.wait("page.steps", (message) => message.turnId === running);
  const queued = sendMessage(tab, chatId, "Second");
  await tab.wait(
    "chat.event",
    (message) =>
      message.event.type === "turn.queued" && message.event.turnId === queued,
  );
  const crashed = await copyAsCrashed(place);
  await appendFile(
    join(crashed.folder, ".conotes", "chats", `${chatId}.jsonl`),
    '{"type":"text","turnId":"',
  );
  const restarted = await serveAgents(crashed, { long }, 60_000);
  const after = await Tab.open(restarted);
  assert.deepEqual(
    after.of("chats.listed")[0]?.chats.map((chat) => chat.id),
    [chatId],
  );
  after.send({ type: "chat.open", chatId });
  await after.wait("chat.opened");
  assert.equal(turnOf(after, chatId, running).status, "failed");
  assert.equal(turnOf(after, chatId, running).error, "The server restarted");
  await turnReaches(after, chatId, queued, ["running"]);
  const pageId = after.pageId("Roadmap.md");
  after.send({ type: "page.subscribe", pageId });
  const snapshot = await after.wait("page.snapshot");
  assert.match(JSON.stringify(snapshot.doc), /Ship comments/);
  after.send({ type: "chat.cancel", chatId, turnId: queued });
  assert.equal(
    (await turnEnded(after, chatId, queued)).stopReason,
    "cancelled",
  );
  await restarted.close();
  await server.close();
});

test("a chat is renamed, given another agent and deleted; computers are configured", async () => {
  const place = await makePlace();
  const server = await serveAgents(place, { gated });
  const tab = await Tab.open(server);
  const listed = tab.of("runtimes.listed")[0]?.runtimes ?? [];
  assert.deepEqual(
    listed.map((runtime) => [runtime.id, runtime.online, runtime.owner]),
    [[server.runtime.id, true, "local"]],
  );
  tab.send({
    type: "runtime.configure",
    runtimeId: server.runtime.id,
    change: { kind: "permissions", permissionDefault: "allow-all" },
  });
  await tab.wait(
    "runtime.changed",
    (message) => message.runtime.permissionDefault === "allow-all",
  );
  const chatId = await newChat(tab, server, "gated");
  tab.send({ type: "chat.rename", chatId, title: "Roadmap review" });
  await tab.wait(
    "chat.changed",
    (message) => message.chat.title === "Roadmap review",
  );
  const agent = { runtimeId: server.runtime.id, agent: "gated", model: "fast" };
  tab.send({ type: "chat.setAgent", chatId, agent });
  await tab.wait(
    "chat.changed",
    (message) => message.chat.agent.model === "fast",
  );
  const turnId = sendMessage(tab, chatId);
  assert.equal((await turnEnded(tab, chatId, turnId)).status, "finished");
  assert.deepEqual(turnOf(tab, chatId, turnId).agent, agent);
  tab.send({ type: "chat.delete", chatId });
  await tab.wait("chat.removed", (message) => message.chatId === chatId);
  await assert.rejects(
    readFile(join(place.folder, ".conotes", "chats", `${chatId}.jsonl`)),
  );
  tab.send({ type: "chat.open", chatId });
  const missing = await tab.wait(
    "error",
    (message) => message.request === "chat.open",
  );
  assert.deepEqual([missing.code, missing.id], ["not-found", chatId]);
  await server.close();
});

test("only a chat nobody named takes its first message as its title", async () => {
  const place = await makePlace();
  const server = await serveAgents(place, {
    replier: { scenario: fakeScenarios.reply },
  });
  const tab = await Tab.open(server);
  const unnamed = await newChat(tab, server, "replier");
  await turnEnded(
    tab,
    unnamed,
    sendMessage(tab, unnamed, "Plan Q2\nin detail"),
  );
  assert.equal(tab.chat(unnamed).title, "Plan Q2");
  const named = await newChat(tab, server, "replier");
  tab.send({ type: "chat.rename", chatId: named, title: "New chat" });
  await tab.wait(
    "chat.event",
    (message) =>
      message.chatId === named && message.event.type === "chat.renamed",
  );
  await turnEnded(tab, named, sendMessage(tab, named, "Plan Q3"));
  assert.equal(tab.chat(named).title, "New chat");
  await server.close();
});
