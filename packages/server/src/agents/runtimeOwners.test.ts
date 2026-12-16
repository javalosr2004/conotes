import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { Role } from "./agentContext";
import { FakeRuntime } from "../testing/fakeRuntime";
import { TestClient, pageIdAt } from "../testing/testClient";
import { makeWorkspace } from "../testing/workspaceFolder";
import { WorkspaceHost } from "../workspace/workspaceHost";

const roles = new Map<string, Role>([
  ["alice", "owner"],
  ["bob", "editor"],
]);
const options = {
  saveDelayMs: 600_000,
  snapshotDelayMs: 600_000,
  accessOf: (userId: string) => ({
    role: roles.get(userId) ?? "viewer",
    pages: [],
  }),
};
const alice = { userId: "alice", name: "Alice" };
const bob = { userId: "bob", name: "Bob" };

async function person(
  host: WorkspaceHost,
  who: { userId: string; name: string },
): Promise<TestClient> {
  const client = new TestClient(host, randomUUID(), who.name, who.userId);
  await client.joined;
  return client;
}

async function refused(
  client: TestClient,
  request: Parameters<TestClient["request"]>[0],
): Promise<string> {
  return client.request(request).then(
    () => "allowed",
    (error: unknown) => (error instanceof Error ? error.message : "refused"),
  );
}

test("only a computer's owner sees it and starts turns on it", async () => {
  const folder = await makeWorkspace({ "Roadmap.md": "## Q1\n\nShip it.\n" });
  const host = await WorkspaceHost.open(folder, options);
  const alicesComputer = await FakeRuntime.attach(host, alice, "alice-mac");
  await FakeRuntime.attach(host, bob, "bob-mac");
  const ana = await person(host, alice);
  const ben = await person(host, bob);
  assert.deepEqual(
    ben.last("runtimes.listed")?.runtimes.map((runtime) => runtime.id),
    ["bob-mac"],
  );
  assert.equal(
    ben.of("runtime.changed").some((m) => m.runtime.id === "alice-mac"),
    false,
  );
  const onAlices = { runtimeId: alicesComputer.id, agent: "fake" };
  const chatId = randomUUID();
  assert.equal(
    await refused(ben, { v: 1, type: "chat.create", chatId, agent: onAlices }),
    "Only the computer's owner can use its agents",
  );
  await ben.request({
    v: 1,
    type: "chat.create",
    chatId,
    agent: { runtimeId: "bob-mac", agent: "fake" },
  });
  assert.equal(
    await refused(ben, {
      v: 1,
      type: "chat.setAgent",
      chatId,
      agent: onAlices,
    }),
    "Only the computer's owner can use its agents",
  );
  assert.equal(
    await refused(ben, {
      v: 1,
      type: "comment.create",
      pageId: pageIdAt(host, "Roadmap.md"),
      threadId: randomUUID(),
      commentId: randomUUID(),
      anchor: { quote: "Ship it.", before: "", after: "" },
      body: "Do this",
      toAgent: { kind: "new", chatId: randomUUID(), agent: onAlices },
    }),
    "Only the computer's owner can use its agents",
  );
  assert.equal(ana.last("runtimes.listed")?.runtimes.length, 1);
  await host.close();
});

test("a computer cannot take another person's computer id or act for its turns", async () => {
  const folder = await makeWorkspace({ "Roadmap.md": "## Q1\n\nShip it.\n" });
  const host = await WorkspaceHost.open(folder, options);
  const real = await FakeRuntime.attach(host, alice, "alice-mac");
  const ana = await person(host, alice);
  await ana.open(pageIdAt(host, "Roadmap.md"));
  const chatId = randomUUID();
  const turnId = randomUUID();
  await ana.request({
    v: 1,
    type: "chat.create",
    chatId,
    agent: { runtimeId: real.id, agent: "fake" },
  });
  await ana.request({
    v: 1,
    type: "chat.send",
    chatId,
    turnId,
    text: "Go",
    context: null,
  });
  await real.waitFor("turn.start");
  const impostor = await FakeRuntime.attach(host, bob, "alice-mac");
  const mallory = await FakeRuntime.attach(host, bob, "bob-mac");
  for (const runtime of [impostor, mallory]) {
    await runtime.receive({
      v: 1,
      type: "file.changed",
      path: "Roadmap.md",
      baseVersion: null,
      content: "## Q1\n\nShip it.\n\nBy someone else.\n",
      by: { chatId, turnId, editId: "forged" },
    });
    assert.equal(
      runtime.sent.some((message) => message.type === "file.result"),
      false,
    );
  }
  assert.equal(
    ana.of("page.steps").some((message) => message.turnId === turnId),
    false,
  );
  await host.close();
});

test("after a restart a queued turn waits for its owner's computer, not one claiming its id", async () => {
  const folder = await makeWorkspace({ "Roadmap.md": "## Q1\n\nShip it.\n" });
  const first = await WorkspaceHost.open(folder, options);
  const computer = await FakeRuntime.attach(first, alice, "alice-mac");
  await computer.detach();
  const ana = await person(first, alice);
  const chatId = randomUUID();
  await ana.request({
    v: 1,
    type: "chat.create",
    chatId,
    agent: { runtimeId: computer.id, agent: "fake" },
  });
  await ana.request({
    v: 1,
    type: "chat.send",
    chatId,
    turnId: randomUUID(),
    text: "Go",
    context: null,
  });
  await first.close();
  const second = await WorkspaceHost.open(folder, options);
  const impostor = await FakeRuntime.attach(second, bob, "alice-mac");
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(
    impostor.sent.some((message) => message.type === "turn.start"),
    false,
  );
  await second.close();
});
