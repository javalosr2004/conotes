import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { mock, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { Role } from "./agentContext";
import { FakeRuntime } from "../testing/fakeRuntime";
import { TestClient, pageIdAt } from "../testing/testClient";
import { makeWorkspace, readText } from "../testing/workspaceFolder";
import { WorkspaceHost } from "../workspace/workspaceHost";

const never = { saveDelayMs: 600_000, snapshotDelayMs: 600_000 };

test("a rejected write is put back, for a page nobody has open and for any file", async () => {
  const folder = await makeWorkspace({
    "Roadmap.md": "## Q1\n\nShip the editor.\n",
    "notes.txt": "kept\n",
    ".conotes/key": "secret\n",
  });
  const roles = new Map<string, Role>([["ana", "editor"]]);
  const host = await WorkspaceHost.open(folder, {
    ...never,
    roleOf: (userId) => roles.get(userId) ?? "viewer",
  });
  const owner = { userId: "ana", name: "Ana" };
  const ana = new TestClient(host, "ana-tab", "Ana", "ana");
  await ana.joined;
  const offline = await FakeRuntime.attach(host, owner);
  await offline.detach();
  const chatId = randomUUID();
  const turnId = randomUUID();
  await ana.request({
    v: 1,
    type: "chat.create",
    chatId,
    agent: { runtimeId: offline.id, agent: "fake" },
  });
  await ana.request({
    v: 1,
    type: "chat.send",
    chatId,
    turnId,
    text: "Go",
    context: null,
  });
  roles.set("ana", "viewer");
  const runtime = await FakeRuntime.attach(host, owner);
  const started = await runtime.waitFor("turn.start");
  assert.equal(started.role, "viewer");
  const paths = ["Roadmap.md", "notes.txt", ".conotes/key"];
  await runtime.receive({
    v: 1,
    type: "turn.event",
    chatId,
    turnId,
    event: {
      type: "step.started",
      stepId: "write",
      title: "Write",
      kind: "edit",
      paths,
    },
  });
  for (const path of paths) {
    await writeFile(join(folder, path), "overwritten\n");
    await runtime.receive({
      v: 1,
      type: "file.changed",
      path,
      baseVersion: null,
      content: "overwritten\n",
      by: { chatId, turnId, editId: "write" },
    });
    const result = await runtime.waitFor(
      "file.result",
      (message) => message.path === path,
    );
    assert.equal(result.result.kind, "rejected");
  }
  assert.match(await readText(folder, "Roadmap.md"), /Ship the editor\.\n$/);
  assert.equal(await readText(folder, "notes.txt"), "kept\n");
  assert.equal(await readText(folder, ".conotes/key"), "secret\n");
  await host.close();
});

test("an agent's write waits for its own report after an earlier one took long to come", async () => {
  const folder = await makeWorkspace({ "Roadmap.md": "Alpha.\n\nBravo.\n" });
  const host = await WorkspaceHost.open(folder, {
    saveDelayMs: 10,
    snapshotDelayMs: 600_000,
  });
  const runtime = await FakeRuntime.attach(host, {
    userId: "local",
    name: "Ana",
  });
  const ana = new TestClient(host, "ana");
  await ana.joined;
  await ana.open(pageIdAt(host, "Roadmap.md"));
  const chatId = randomUUID();
  const turnId = randomUUID();
  await ana.request({
    v: 1,
    type: "chat.create",
    chatId,
    agent: { runtimeId: runtime.id, agent: "fake" },
  });
  await ana.request({
    v: 1,
    type: "chat.send",
    chatId,
    turnId,
    text: "Go",
    context: null,
  });
  await runtime.waitFor("turn.start");
  const agentWrite = async (editId: string, content: string) => {
    await runtime.receive({
      v: 1,
      type: "file.changed",
      path: "Roadmap.md",
      baseVersion: null,
      content,
      by: { chatId, turnId, editId },
    });
  };
  const first = "Alpha, first.\n\nBravo.\n";
  const second = `${first}\nCharlie.\n`;
  await writeFile(join(folder, "Roadmap.md"), first);
  ana.type(" typed");
  await ana.pushUntilConfirmed();
  await sleep(100);
  await writeFile(join(folder, "Roadmap.md"), second);
  await agentWrite("edit-1", first);
  mock.timers.enable({ apis: ["Date"], now: Date.now() + 1000 });
  try {
    await sleep(100);
    await agentWrite("edit-2", second);
  } finally {
    mock.timers.reset();
  }
  const fromDisk = ana.messages.filter(
    (message) => message.type === "page.steps" && message.clientId === "disk",
  );
  assert.deepEqual(fromDisk, []);
  await host.close();
  assert.match(await readText(folder, "Roadmap.md"), /Charlie\./);
});

test("an agent's write reported after the server took it in still undoes with its turn", async () => {
  const before = "Alpha.\n\nBravo.\n";
  const written = "Alpha, agent.\n\nBravo.\n";
  const folder = await makeWorkspace({ "Roadmap.md": before });
  const host = await WorkspaceHost.open(folder, never);
  const runtime = await FakeRuntime.attach(host, {
    userId: "local",
    name: "Ana",
  });
  const ana = new TestClient(host, "ana");
  await ana.joined;
  const pageId = pageIdAt(host, "Roadmap.md");
  await ana.open(pageId);
  const chatId = randomUUID();
  const turnId = randomUUID();
  await ana.request({
    v: 1,
    type: "chat.create",
    chatId,
    agent: { runtimeId: runtime.id, agent: "fake" },
  });
  await ana.request({
    v: 1,
    type: "chat.send",
    chatId,
    turnId,
    text: "Go",
    context: null,
  });
  await runtime.waitFor("turn.start");
  await writeFile(join(folder, "Roadmap.md"), written);
  await ana.request({ v: 1, type: "page.unsubscribe", pageId });
  assert.notEqual(await readText(folder, "Roadmap.md"), written);
  await runtime.receive({
    v: 1,
    type: "file.changed",
    path: "Roadmap.md",
    baseVersion: null,
    content: written,
    before,
    by: { chatId, turnId, editId: "edit-1" },
  });
  await runtime.receive({
    v: 1,
    type: "turn.ended",
    chatId,
    turnId,
    result: { kind: "finished", stopReason: "end_turn" },
  });
  await ana.request({ v: 1, type: "chat.undo", chatId, turnId, editId: null });
  assert.deepEqual(ana.of("undo.refused"), []);
  assert.match(
    await readText(folder, "Roadmap.md"),
    /^(---\n[\s\S]*?\n---\n)?Alpha\.\n\nBravo\.\n$/,
  );
  await host.close();
});
