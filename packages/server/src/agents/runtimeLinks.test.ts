import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { FakeRuntime } from "../testing/fakeRuntime";
import { TestClient } from "../testing/testClient";
import { makeWorkspace } from "../testing/workspaceFolder";
import { WorkspaceHost } from "../workspace/workspaceHost";

const never = { saveDelayMs: 600_000, snapshotDelayMs: 600_000 };
const me = { userId: "local", name: "You" };

async function opened() {
  const folder = await makeWorkspace({ "Roadmap.md": "## Q1\n\nShip it.\n" });
  const host = await WorkspaceHost.open(folder, never);
  const tab = new TestClient(host, randomUUID(), "You", "local");
  await tab.joined;
  return { host, tab };
}

test("a deleted chat is forgotten by the computer that ran it", async () => {
  const { host, tab } = await opened();
  const runtime = await FakeRuntime.attach(host, me, "my-mac");
  const chatId = randomUUID();
  const turnId = randomUUID();
  await tab.request({
    v: 1,
    type: "chat.create",
    chatId,
    agent: { runtimeId: runtime.id, agent: "fake" },
  });
  await tab.request({
    v: 1,
    type: "chat.send",
    chatId,
    turnId,
    text: "Go",
    context: null,
  });
  await runtime.waitFor("turn.start");
  await runtime.receive({
    v: 1,
    type: "session.ready",
    chatId,
    turnId,
    sessionId: "session-1",
    resumed: false,
  });
  await tab.request({ v: 1, type: "chat.delete", chatId });
  await runtime.waitFor("chat.deleted", (message) => message.chatId === chatId);
  await host.close();
});

test("a computer that reconnects before its old link drops stays online and keeps its turns", async () => {
  const { host, tab } = await opened();
  const oldLink = await FakeRuntime.attach(host, me, "my-mac");
  const idle = await FakeRuntime.attach(host, me, "my-mac");
  await oldLink.detach();
  assert.equal(tab.of("runtime.changed").at(-1)?.runtime.online, true);
  const chatId = randomUUID();
  const turnId = randomUUID();
  await tab.request({
    v: 1,
    type: "chat.create",
    chatId,
    agent: { runtimeId: "my-mac", agent: "fake" },
  });
  await tab.request({
    v: 1,
    type: "chat.send",
    chatId,
    turnId,
    text: "Go",
    context: null,
  });
  await idle.waitFor("turn.start");
  const newLink = await FakeRuntime.attach(host, me, "my-mac");
  await idle.detach();
  await oldLink.receive({
    v: 1,
    type: "turn.ended",
    chatId,
    turnId,
    result: { kind: "failed", error: "From a stale link" },
  });
  assert.equal(tab.of("runtime.changed").at(-1)?.runtime.online, true);
  assert.deepEqual(
    tab.of("chat.event").filter((m) => m.event.type === "turn.failed"),
    [],
  );
  await newLink.receive({
    v: 1,
    type: "turn.ended",
    chatId,
    turnId,
    result: { kind: "finished", stopReason: "end_turn" },
  });
  await host.close();
});
