import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mock, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { Role } from "./agentContext";
import { startTurn } from "../testing/agentTurn";
import { FakeRuntime } from "../testing/fakeRuntime";
import { TestClient, pageIdAt } from "../testing/testClient";
import {
  eventually,
  makeWorkspace,
  readText,
} from "../testing/workspaceFolder";
import { WorkspaceHost } from "../workspace/workspaceHost";

const never = { saveDelayMs: 600_000, snapshotDelayMs: 600_000 };

test("a rejected write is put back, for a page nobody has open and for any file the runtime kept", async () => {
  const files: Record<string, string> = {
    "Roadmap.md": "## Q1\n\nShip the editor.\n",
    "notes.txt": "kept\n",
    ".conotes/key": "secret\n",
    "export.csv": "too large to keep\n",
  };
  const unkept = "export.csv";
  const folder = await makeWorkspace(files);
  const roles = new Map<string, Role>([["ana", "editor"]]);
  const host = await WorkspaceHost.open(folder, {
    ...never,
    accessOf: (userId) => ({ role: roles.get(userId) ?? "viewer", pages: [] }),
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
  const paths = ["Roadmap.md", "notes.txt", ".conotes/key", unkept];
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
      ...(path === unkept ? {} : { before: files[path] }),
      by: { chatId, turnId, editId: "write" },
    });
    const { result } = await runtime.waitFor(
      "file.result",
      (message) => message.path === path,
    );
    assert.equal(result.kind, "rejected");
    assert.match(
      result.reason,
      path === unkept ? /could not be undone/ : /change was undone/,
    );
  }
  assert.equal(await readText(folder, unkept), "overwritten\n");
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

test("putting back or undoing a write never writes through a link into .conotes or out of the workspace", async () => {
  const folder = await makeWorkspace({
    "Roadmap.md": "## Q1\n",
    ".conotes/key": "secret\n",
  });
  const outside = await mkdtemp(join(tmpdir(), "conotes-outside-"));
  await writeFile(join(outside, "kept.txt"), "kept\n");
  await symlink(outside, join(folder, "away"));
  await symlink(join(folder, ".conotes"), join(folder, "state"));
  const roles = new Map<string, Role>();
  const host = await WorkspaceHost.open(folder, {
    ...never,
    accessOf: (userId) => ({ role: roles.get(userId) ?? "viewer", pages: [] }),
  });
  const owner = { userId: "ana", name: "Ana" };
  const ana = new TestClient(host, "ana-tab", "Ana", "ana");
  await ana.joined;
  const turn = async (role: Role) => {
    roles.set("ana", "editor");
    const runtimeId = `mac-${role}`;
    await (await FakeRuntime.attach(host, owner, runtimeId)).detach();
    const chatId = randomUUID();
    const turnId = randomUUID();
    await ana.request({
      v: 1,
      type: "chat.create",
      chatId,
      agent: { runtimeId, agent: "fake" },
    });
    await ana.request({
      v: 1,
      type: "chat.send",
      chatId,
      turnId,
      text: "Go",
      context: null,
    });
    roles.set("ana", role);
    const runtime = await FakeRuntime.attach(host, owner, runtimeId);
    await runtime.waitFor("turn.start");
    const write = async (path: string, before: string) => {
      await runtime.receive({
        v: 1,
        type: "file.changed",
        path,
        baseVersion: null,
        content: "written\n",
        before,
        by: { chatId, turnId, editId: path },
      });
      return runtime.waitFor(
        "file.result",
        (message) => message.by.editId === path,
      );
    };
    const end = () =>
      runtime.receive({
        v: 1,
        type: "turn.ended",
        chatId,
        turnId,
        result: { kind: "finished", stopReason: "end_turn" },
      });
    return { chatId, turnId, write, end };
  };
  const viewer = await turn("viewer");
  for (const path of [".conotes/key", "state/key", "away/kept.txt"]) {
    assert.equal(
      (await viewer.write(path, "forged\n")).result.kind,
      "rejected",
    );
  }
  assert.equal(await readText(folder, ".conotes/key"), "secret\n");
  assert.equal(await readFile(join(outside, "kept.txt"), "utf8"), "kept\n");
  await viewer.end();
  const editor = await turn("editor");
  await mkdir(join(folder, "here"));
  await writeFile(join(folder, "here", "kept.txt"), "written\n");
  assert.equal(
    (await editor.write("here/kept.txt", "kept\n")).result.kind,
    "applied",
  );
  await editor.end();
  await rm(join(folder, "here"), { recursive: true });
  await writeFile(join(outside, "kept.txt"), "written\n");
  await symlink(outside, join(folder, "here"));
  await ana
    .request({
      v: 1,
      type: "chat.undo",
      chatId: editor.chatId,
      turnId: editor.turnId,
      editId: null,
    })
    .catch(() => undefined);
  await eventually(
    () =>
      ana.of("undo.refused").length > 0 ||
      ana.of("chat.event").some((m) => m.event.type === "turn.undone"),
  );
  assert.equal(await readFile(join(outside, "kept.txt"), "utf8"), "written\n");
  await host.close();
});

test("an agent's write reported after the server took it in still undoes with its turn", async () => {
  const before = "Alpha.\n\nBravo.\n";
  const written = "Alpha, agent.\n\nBravo.\n";
  const { folder, host, runtime, ana, pageId, chatId, turnId } =
    await startTurn({ "Roadmap.md": before });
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
