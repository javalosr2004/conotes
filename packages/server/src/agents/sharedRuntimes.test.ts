import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { IncomingMessage } from "node:http";
import { Socket } from "node:net";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import type { Role } from "./agentContext";
import type { ServerToRuntimeMessage } from "@conotes/protocol";
import {
  FakeRuntime,
  fakeRuntimeKey,
  fakeRuntimeStatus,
} from "../testing/fakeRuntime";
import { TestClient } from "../testing/testClient";
import { eventually, makeWorkspace } from "../testing/workspaceFolder";
import { WorkspaceHost } from "../workspace/workspaceHost";

const roles = new Map<string, Role>([
  ["alice", "owner"],
  ["bob", "editor"],
  ["vic", "viewer"],
]);
const options = {
  saveDelayMs: 600_000,
  snapshotDelayMs: 600_000,
  accessOf: (userId: string) => ({
    role: roles.get(userId) ?? null,
    pages: [],
  }),
};
const alice = { userId: "alice", name: "Alice" };

async function person(
  host: WorkspaceHost,
  userId: string,
): Promise<TestClient> {
  const client = new TestClient(host, randomUUID(), userId, userId);
  await client.joined;
  return client;
}

async function send(client: TestClient, runtimeId: string): Promise<string> {
  const chatId = randomUUID();
  await client.request({
    v: 1,
    type: "chat.create",
    chatId,
    agent: { runtimeId, agent: "fake" },
  });
  await client.request({
    v: 1,
    type: "chat.send",
    chatId,
    turnId: randomUUID(),
    text: "Go",
    context: null,
  });
  return chatId;
}

test("a shared computer runs members' turns as them, and unsharing stops it", async () => {
  const folder = await makeWorkspace({ "Roadmap.md": "Ship it.\n" });
  const host = await WorkspaceHost.open(folder, options);
  const box = await FakeRuntime.attach(host, alice, "box");
  const ana = await person(host, "alice");
  const ben = await person(host, "bob");
  assert.deepEqual(ben.last("runtimes.listed")?.runtimes, []);

  await host.computers.share("alice", "box", true);
  const listed = ben.last("runtimes.listed")?.runtimes ?? [];
  assert.deepEqual(
    listed.map((runtime) => [runtime.id, runtime.owner, runtime.shared]),
    [["box", "alice", true]],
  );
  await send(ben, "box");
  const start = await box.waitFor("turn.start");
  assert.deepEqual(start.startedBy, { userId: "bob", name: "bob" });
  assert.equal(start.role, "editor");
  await assert.rejects(
    ben.request({
      v: 1,
      type: "runtime.configure",
      runtimeId: "box",
      change: { kind: "permissions", permissionDefault: "allow-all" },
    }),
    /Only the computer's owner can change it/,
  );
  await assert.rejects(
    host.computers.share("bob", "box", false),
    /Only the computer's owner can share it/,
  );

  await box.detach();
  const waiting = await send(ben, "box");
  const own = await send(ana, "box");
  await host.computers.share("alice", "box", false);
  assert.deepEqual(ben.last("runtimes.listed")?.runtimes, []);
  await ben.request({ v: 1, type: "chat.open", chatId: waiting });
  assert.match(
    JSON.stringify(ben.last("chat.opened")?.events.at(-1)),
    /stopped sharing/,
  );
  await ana.request({ v: 1, type: "chat.open", chatId: own });
  assert.equal(
    ana
      .last("chat.opened")
      ?.events.some((event) => event.type === "turn.failed"),
    false,
  );
  await host.close();
});

test("a queued turn waits for its offline computer, runs when it is back, and can be cancelled", async () => {
  const folder = await makeWorkspace({ "Roadmap.md": "Ship it.\n" });
  const host = await WorkspaceHost.open(folder, options);
  const mac = await FakeRuntime.attach(host, alice, "mac");
  await mac.detach();
  const ana = await person(host, "alice");
  const chatId = await send(ana, "mac");
  await eventually(() => ana.last("chat.changed")?.chat.status === "queued");
  const back = await FakeRuntime.attach(host, alice, "mac");
  const start = await back.waitFor("turn.start");
  assert.equal(start.chatId, chatId);
  await back.receive({
    v: 1,
    type: "turn.ended",
    chatId,
    turnId: start.turnId,
    result: { kind: "finished", stopReason: "end_turn" },
  });

  await back.detach();
  const turnId = randomUUID();
  await ana.request({
    v: 1,
    type: "chat.send",
    chatId,
    turnId,
    text: "Again",
    context: null,
  });
  await ana.request({ v: 1, type: "chat.cancel", chatId, turnId });
  const again = await FakeRuntime.attach(host, alice, "mac");
  await host.idle();
  assert.equal(
    again.sent.some((message) => message.type === "turn.start"),
    false,
  );
  assert.equal(ana.last("chat.changed")?.chat.status, "idle");
  await host.close();
});

test("removing a computer fails the turns waiting for it", async () => {
  const folder = await makeWorkspace({ "Roadmap.md": "Ship it.\n" });
  const host = await WorkspaceHost.open(folder, options);
  const mac = await FakeRuntime.attach(host, alice, "mac");
  await mac.detach();
  const ana = await person(host, "alice");
  const chatId = await send(ana, "mac");
  await host.computers.forget("mac");
  await ana.request({ v: 1, type: "chat.open", chatId });
  const last = ana.last("chat.opened")?.events.at(-1);
  assert.equal(last?.type, "turn.failed");
  assert.match(JSON.stringify(last), /That computer was removed/);
  await host.close();
});

test("each member's turns on a shared computer run in a mirror of their own, which ends when their access does", async () => {
  const folder = await makeWorkspace({ "Roadmap.md": "Ship it.\n" });
  const host = await WorkspaceHost.open(folder, options);
  host.computers.paired(
    { id: "box", name: "Box", publicKey: fakeRuntimeKey, shared: false },
    alice,
  );
  const box = await FakeRuntime.attach(
    host,
    alice,
    "box",
    fakeRuntimeStatus,
    true,
  );
  await host.computers.share("alice", "box", true);
  const ana = await person(host, "alice");
  const ben = await person(host, "bob");
  const anaChat = await send(ana, "box");
  const benChat = await send(ben, "box");
  const starts = (): ServerToRuntimeMessage[] =>
    box.sent.filter((message) => message.type === "turn.start");
  await eventually(() => starts().length === 2);
  assert.deepEqual(
    starts().map((message) =>
      message.type === "turn.start" ? [message.chatId, message.mirror] : null,
    ),
    [
      [anaChat, undefined],
      [benChat, "bob"],
    ],
  );
  const caughtUp = (mirror: string | undefined): string[] | undefined =>
    box.sent
      .flatMap((message) =>
        message.type === "mirror.caughtUp" && message.mirror === mirror
          ? [message.paths]
          : [],
      )
      .at(-1);
  const since = (mirror?: string): Promise<void> =>
    box.receive({
      v: 1,
      type: "mirror.since",
      seq: 0,
      epoch: null,
      ...(mirror === undefined ? {} : { mirror }),
    });
  const dropped = (mirror: string): number =>
    box.sent.filter(
      (message) => message.type === "mirror.drop" && message.mirror === mirror,
    ).length;
  await since();
  await since("bob");
  assert.deepEqual(caughtUp(undefined)?.toSorted(), [
    `.conotes/chats/${anaChat}.jsonl`,
    ".conotes/workspace.json",
    "Roadmap.md",
  ]);
  assert.deepEqual(caughtUp("bob")?.toSorted(), [
    `.conotes/chats/${benChat}.jsonl`,
    ".conotes/workspace.json",
    "Roadmap.md",
  ]);

  await since("carol");
  assert.equal(dropped("carol"), 1);
  assert.equal(caughtUp("carol"), undefined);

  await host.computers.share("alice", "box", false);
  assert.equal(dropped("bob"), 1);
  await since("bob");
  assert.equal(dropped("bob"), 2);

  await host.computers.share("alice", "box", true);
  await since("bob");
  assert.equal(dropped("bob"), 2);
  roles.delete("bob");
  await host.accessChanged("bob");
  roles.set("bob", "editor");
  assert.equal(dropped("bob"), 3);
  await host.close();
});

test("a computer's owner never writes with a member's role through that member's mirror", async () => {
  const folder = await makeWorkspace({
    "Roadmap.md": "Ship it.\n",
    "notes.txt": "Notes.\n",
  });
  const host = await WorkspaceHost.open(folder, options);
  const vic = { userId: "vic", name: "Vic" };
  host.computers.paired(
    { id: "box", name: "Box", publicKey: fakeRuntimeKey, shared: false },
    vic,
  );
  const box = await FakeRuntime.attach(
    host,
    vic,
    "box",
    fakeRuntimeStatus,
    true,
  );
  await host.computers.share("vic", "box", true);
  const ben = await person(host, "bob");
  const chatId = await send(ben, "box");
  const start = await box.waitFor("turn.start");
  await box.receive({
    v: 1,
    type: "mirror.since",
    seq: 0,
    epoch: null,
    mirror: "bob",
  });
  const onDisk = (path: string): Promise<string> =>
    readFile(join(folder, path), "utf8");
  const upload = (): Promise<void> => {
    const mirror = host.computers.mirrorOf("box", "bob");
    assert.notEqual(mirror, null);
    const request = new IncomingMessage(new Socket());
    request.push("Uploaded.\n");
    request.push(null);
    return host.computers.upload(
      mirror ?? { runtimeId: "box", ownerId: "bob" },
      request,
      ["notes.txt"],
    );
  };

  await box.receive({
    v: 1,
    type: "file.changed",
    path: "Roadmap.md",
    baseVersion: null,
    content: "Bob's agent, on a viewer's computer.\n",
    before: "Ship it.\n",
    mirror: "bob",
    by: { chatId, turnId: start.turnId, editId: "e1" },
  });
  await box.receive({
    v: 1,
    type: "file.changed",
    path: "Roadmap.md",
    baseVersion: null,
    content: "Vic, during Bob's turn.\n",
    before: "Ship it.\n",
    mirror: "bob",
  });
  await assert.rejects(upload(), /viewer's agent cannot edit/);
  await box.receive({
    v: 1,
    type: "turn.ended",
    chatId,
    turnId: start.turnId,
    result: { kind: "finished", stopReason: "end_turn" },
  });
  await box.receive({
    v: 1,
    type: "file.changed",
    path: "Roadmap.md",
    baseVersion: null,
    content: "Vic, as Bob, later.\n",
    before: "Ship it.\n",
    mirror: "bob",
  });
  await box.receive({
    v: 1,
    type: "file.removed",
    path: "notes.txt",
    mirror: "bob",
  });
  await assert.rejects(upload(), /cannot open that page/);
  await host.idle();
  assert.equal(await onDisk("Roadmap.md"), "Ship it.\n");
  assert.equal(await onDisk("notes.txt"), "Notes.\n");
  const results = box.sent.flatMap((message) =>
    message.type === "file.result" ? [message.result.kind] : [],
  );
  assert.deepEqual(results, ["rejected"]);
  await host.close();
});

test("a message to a computer that is unshared or gone after a restart fails at once", async () => {
  const folder = await makeWorkspace({ "Roadmap.md": "Ship it.\n" });
  const box = {
    runtime: {
      id: "box",
      name: "Box",
      publicKey: fakeRuntimeKey,
      shared: true,
    },
    owner: alice,
  };
  const failure = async (
    client: TestClient,
    chatId: string,
  ): Promise<string> => {
    await client.request({
      v: 1,
      type: "chat.send",
      chatId,
      turnId: randomUUID(),
      text: "Hi",
      context: null,
    });
    await client.request({ v: 1, type: "chat.open", chatId });
    const events = client.last("chat.opened")?.events ?? [];
    const failed = events.findLast((event) => event.type === "turn.failed");
    return failed?.type === "turn.failed" ? failed.error : "";
  };
  let host = await WorkspaceHost.open(folder, { ...options, computers: [box] });
  const ben = await person(host, "bob");
  const chatId = randomUUID();
  await ben.request({
    v: 1,
    type: "chat.create",
    chatId,
    agent: { runtimeId: "box", agent: "fake" },
  });
  await host.computers.share("alice", "box", false);
  assert.equal(
    await failure(ben, chatId),
    "Its owner stopped sharing that computer",
  );
  await host.close();
  host = await WorkspaceHost.open(folder, { ...options, computers: [] });
  assert.equal(
    await failure(await person(host, "bob"), chatId),
    "That computer was removed",
  );
  await host.close();
});

test("a member's mirror goes when they delete or move their last chat on the shared computer", async () => {
  const folder = await makeWorkspace({ "Roadmap.md": "Ship it.\n" });
  const bob = { userId: "bob", name: "Bob" };
  const host = await WorkspaceHost.open(folder, {
    ...options,
    computers: [
      {
        runtime: {
          id: "box",
          name: "Box",
          publicKey: fakeRuntimeKey,
          shared: true,
        },
        owner: alice,
      },
      {
        runtime: {
          id: "own",
          name: "Own",
          publicKey: fakeRuntimeKey,
          shared: false,
        },
        owner: bob,
      },
    ],
  });
  const box = await FakeRuntime.attach(
    host,
    alice,
    "box",
    fakeRuntimeStatus,
    true,
  );
  await FakeRuntime.attach(host, bob, "own", fakeRuntimeStatus, true);
  const ben = await person(host, "bob");
  const drops = (): number =>
    box.sent.filter(
      (message) => message.type === "mirror.drop" && message.mirror === "bob",
    ).length;
  const twoChats = [await send(ben, "box"), await send(ben, "box")];
  await box.receive({
    v: 1,
    type: "mirror.since",
    seq: 0,
    epoch: null,
    mirror: "bob",
  });
  assert.notEqual(host.computers.mirrorOf("box", "bob"), null);
  await ben.request({ v: 1, type: "chat.delete", chatId: twoChats[0] ?? "" });
  assert.equal(drops(), 0);
  await ben.request({
    v: 1,
    type: "chat.setAgent",
    chatId: twoChats[1] ?? "",
    agent: { runtimeId: "own", agent: "fake" },
  });
  assert.equal(drops(), 1);
  assert.equal(host.computers.mirrorOf("box", "bob"), null);
  assert.equal(drops(), 1);

  const last = await send(ben, "box");
  await box.receive({
    v: 1,
    type: "mirror.since",
    seq: 0,
    epoch: null,
    mirror: "bob",
  });
  await ben.request({ v: 1, type: "chat.delete", chatId: last });
  assert.equal(drops(), 2);
  await host.close();
});

test("a member may keep at most 20 runs waiting for someone else's computer", async () => {
  const folder = await makeWorkspace({ "Roadmap.md": "Ship it.\n" });
  const host = await WorkspaceHost.open(folder, options);
  const box = await FakeRuntime.attach(host, alice, "box");
  await host.computers.share("alice", "box", true);
  await box.detach();
  const ben = await person(host, "bob");
  const ana = await person(host, "alice");
  const fill = async (client: TestClient, count: number): Promise<string> => {
    const chatId = await send(client, "box");
    for (let sent = 1; sent < count; sent += 1) {
      await client.request({
        v: 1,
        type: "chat.send",
        chatId,
        turnId: randomUUID(),
        text: "Again",
        context: null,
      });
    }
    await client.request({ v: 1, type: "chat.open", chatId });
    return chatId;
  };
  await fill(ben, 21);
  const events = ben.last("chat.opened")?.events ?? [];
  assert.equal(
    events.filter((event) => event.type === "turn.queued").length,
    21,
  );
  const failed = events.filter((event) => event.type === "turn.failed");
  assert.equal(failed.length, 1);
  assert.match(
    JSON.stringify(failed[0]),
    /You already have 20 runs waiting for .*, the most allowed on someone else's computer/,
  );
  await fill(ana, 21);
  assert.equal(
    ana
      .last("chat.opened")
      ?.events.filter((event) => event.type === "turn.failed").length,
    0,
  );
  await host.close();
});
