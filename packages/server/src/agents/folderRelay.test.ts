import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { ClientMessage, FolderAnswer } from "@conotes/protocol";
import type { Role } from "./agentContext";
import { FakeRuntime } from "../testing/fakeRuntime";
import { TestClient } from "../testing/testClient";
import { eventually, makeWorkspace } from "../testing/workspaceFolder";
import { WorkspaceHost } from "../workspace/workspaceHost";

const roles = new Map<string, Role | null>([
  ["alice", "owner"],
  ["bob", "editor"],
  ["guest", null],
]);
const alice = { userId: "alice", name: "Alice" };
const bob = { userId: "bob", name: "Bob" };
const listedHome: FolderAnswer = {
  kind: "listed",
  listing: {
    path: "/Users/alice",
    parent: "/Users",
    home: "/Users/alice",
    entries: [{ name: "Notes", kind: "folder", link: false }],
    truncated: false,
  },
};

async function setUp() {
  const host = await WorkspaceHost.open(
    await makeWorkspace({ "Plan.md": "# Plan\n" }),
    {
      saveDelayMs: 600_000,
      snapshotDelayMs: 600_000,
      accessOf: (userId: string) => ({
        role: roles.get(userId) ?? null,
        pages: [],
      }),
    },
  );
  const mac = await FakeRuntime.attach(host, alice, "alice-mac");
  const bobs = await FakeRuntime.attach(host, bob, "bob-mac");
  const person = async (userId: string): Promise<TestClient> => {
    const client = new TestClient(host, randomUUID(), userId, userId);
    await client.joined;
    return client;
  };
  return { host, mac, bobs, person };
}

function ask(
  runtimeId: string,
  requestId = randomUUID(),
): Extract<ClientMessage, { type: "folders.list" }> {
  return {
    v: 1,
    type: "folders.list",
    requestId,
    runtimeId,
    request: { path: null, hidden: false, files: false },
  };
}

async function outcome(
  client: TestClient,
  message: ClientMessage,
): Promise<string> {
  return client.request(message).then(
    () => "relayed",
    (error: unknown) => (error instanceof Error ? error.message : "refused"),
  );
}

function answers(client: TestClient, requestId: string): FolderAnswer[] {
  return client.messages.flatMap((message) =>
    message.type === "folders.listed" && message.requestId === requestId
      ? [message.answer]
      : [],
  );
}

test("a person's own computer lists its folders for them alone, and nothing is kept or logged", async () => {
  const { host, mac, person } = await setUp();
  const ana = await person("alice");
  const ben = await person("bob");
  const logged: unknown[] = [];
  const original = { error: console.error, log: console.log };
  console.error = (...items: unknown[]) => logged.push(...items);
  console.log = (...items: unknown[]) => logged.push(...items);
  try {
    const request = ask(mac.id);
    assert.equal(await outcome(ana, request), "relayed");
    const relayed = await mac.waitFor(
      "folders.list",
      (message) => message.requestId === request.requestId,
    );
    assert.deepEqual(relayed, {
      v: 1,
      type: "folders.list",
      requestId: request.requestId,
      request: request.request,
    });
    await mac.receive({
      v: 1,
      type: "folders.listed",
      requestId: request.requestId,
      answer: listedHome,
    });
    await eventually(() => answers(ana, request.requestId)[0]);
    assert.deepEqual(answers(ana, request.requestId), [listedHome]);
    assert.deepEqual(answers(ben, request.requestId), []);
    await mac.receive({
      v: 1,
      type: "folders.listed",
      requestId: request.requestId,
      answer: listedHome,
    });
    assert.equal(answers(ana, request.requestId).length, 1);
  } finally {
    console.error = original.error;
    console.log = original.log;
  }
  assert.deepEqual(logged, []);
  await host.close();
});

test("only a computer's owner may browse it, shared or not, and guests never", async () => {
  const { host, mac, bobs, person } = await setUp();
  const ana = await person("alice");
  const ben = await person("bob");
  const guest = await person("guest");
  await host.agents.shareRuntime("alice", mac.id, true);
  const refusal = "Only the computer's owner can browse its folders";
  assert.equal(await outcome(ben, ask(mac.id)), refusal);
  assert.equal(await outcome(ana, ask(bobs.id)), refusal);
  assert.equal(
    await outcome(guest, ask(mac.id)),
    "Only members of this workspace can do that",
  );
  assert.equal(await outcome(ana, ask("nobody")), "No such computer");
  assert.equal(
    mac.sent.filter((message) => message.type === "folders.list").length,
    0,
  );
  await host.close();
});

test("an answer from another computer is ignored, and an offline one fails at once", async () => {
  const { host, mac, bobs, person } = await setUp();
  const ana = await person("alice");
  const request = ask(mac.id);
  await ana.request(request);
  await bobs.receive({
    v: 1,
    type: "folders.listed",
    requestId: request.requestId,
    answer: listedHome,
  });
  assert.deepEqual(answers(ana, request.requestId), []);
  await mac.detach();
  await eventually(() => answers(ana, request.requestId)[0]);
  assert.deepEqual(answers(ana, request.requestId), [
    { kind: "failed", message: "That computer went offline" },
  ]);
  assert.equal(await outcome(ana, ask(mac.id)), "That computer is offline");
  await host.close();
});
