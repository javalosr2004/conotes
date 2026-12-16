import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import type { Role } from "./agentContext";
import { FakeRuntime } from "../testing/fakeRuntime";
import { TestClient } from "../testing/testClient";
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
