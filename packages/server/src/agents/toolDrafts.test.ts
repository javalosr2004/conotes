import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { FakeRuntime } from "../testing/fakeRuntime";
import { TestClient, pageIdAt } from "../testing/testClient";
import { makeWorkspace, readText } from "../testing/workspaceFolder";
import { WorkspaceHost } from "../workspace/workspaceHost";

const page = "## Q1\n\nShip the editor.\n\n## Notes\n\nKeep this.\n";
const never = { saveDelayMs: 600_000, snapshotDelayMs: 600_000 };

async function draftTurn(
  files: Record<string, string> = { "Roadmap.md": page },
) {
  const folder = await makeWorkspace(files);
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
  const address = { v: 1, chatId, turnId } as const;
  return { folder, host, runtime, ana, pageId, chatId, turnId, address };
}

test("a native edit's input streams into the page at its old text until its write lands", async () => {
  const { folder, host, runtime, ana, pageId, address } = await draftTurn();
  await runtime.receive({
    ...address,
    type: "edit.draft",
    editId: "toolu_1",
    path: "Roadmap.md",
    find: "Ship the editor.",
  });
  for (const delta of ["Ship the editor.\n\n## Q2", "\n\nWrite comments."]) {
    await runtime.receive({
      ...address,
      type: "edit.chunk",
      editId: "toolu_1",
      delta,
    });
  }
  const started = ana.last("preview.started");
  assert.ok(started !== undefined);
  assert.equal(started.pageId, pageId);
  assert.equal(started.editId, "toolu_1");
  assert.ok(started.from < started.to);
  assert.equal(
    ana.editor().doc.textBetween(started.from, started.to),
    "Ship the editor.",
  );
  assert.equal(
    ana
      .of("preview.text")
      .map((message) => message.delta)
      .join(""),
    "Ship the editor.\n\n## Q2\n\nWrite comments.",
  );
  const caret = ana.last("presence.changed")?.peers.find((peer) => peer.agent);
  assert.equal(caret?.selection?.anchor, started.from);
  assert.equal(ana.of("preview.ended").length, 0);

  const written = page.replace(
    "Ship the editor.",
    "Ship the editor.\n\n## Q2\n\nWrite comments.",
  );
  await writeFile(join(folder, "Roadmap.md"), written);
  await runtime.receive({
    v: 1,
    type: "file.changed",
    path: "Roadmap.md",
    baseVersion: null,
    content: written,
    by: { ...address, editId: "toolu_1" },
  });
  const steps = ana.of("page.steps").find((item) => item.editId === "toolu_1");
  assert.ok(steps !== undefined);
  const ended = ana.messages.findIndex(
    (message) => message.type === "preview.ended",
  );
  assert.ok(ended > ana.messages.indexOf(steps));
  assert.match(ana.text(), /Q2\nWrite comments\.\nNotes/);
  await host.close();
});

test("a native edit that fails takes its preview away and leaves the page", async () => {
  const { folder, host, runtime, ana, address } = await draftTurn();
  await runtime.receive({
    ...address,
    type: "edit.draft",
    editId: "toolu_1",
    path: "Roadmap.md",
    find: "Ship the editor.",
  });
  await runtime.receive({
    ...address,
    type: "edit.chunk",
    editId: "toolu_1",
    delta: "Refused text",
  });
  await runtime.receive({
    ...address,
    type: "edit.dropped",
    editId: "toolu_1",
  });
  assert.equal(ana.last("preview.ended")?.editId, "toolu_1");
  await runtime.receive({
    ...address,
    type: "turn.ended",
    result: { kind: "finished", stopReason: "end_turn" },
  });
  assert.equal(ana.of("page.steps").length, 0);
  assert.equal(await readText(folder, "Roadmap.md"), page);
  await host.close();
});

test("a draft still open when the turn ends is dropped, never written", async () => {
  const { folder, host, runtime, ana, address } = await draftTurn();
  await runtime.receive({
    ...address,
    type: "edit.draft",
    editId: "toolu_1",
    path: "Roadmap.md",
  });
  await runtime.receive({
    ...address,
    type: "edit.chunk",
    editId: "toolu_1",
    delta: "# A whole new page",
  });
  const started = ana.last("preview.started");
  assert.deepEqual(
    [started?.from, started?.to],
    [0, ana.editor().doc.content.size],
  );
  await runtime.receive({
    ...address,
    type: "turn.ended",
    result: { kind: "finished", stopReason: "end_turn" },
  });
  assert.equal(ana.last("preview.ended")?.editId, "toolu_1");
  assert.equal(ana.of("page.steps").length, 0);
  assert.equal(await readText(folder, "Roadmap.md"), page);
  await host.close();
});

test("a draft whose old text is not in the page shows nothing", async () => {
  const { host, runtime, ana, address } = await draftTurn();
  await runtime.receive({
    ...address,
    type: "edit.draft",
    editId: "toolu_1",
    path: "Roadmap.md",
    find: "Not in the page.",
  });
  await runtime.receive({
    ...address,
    type: "edit.chunk",
    editId: "toolu_1",
    delta: "Lost text",
  });
  assert.equal(ana.of("preview.started").length, 0);
  assert.equal(ana.of("preview.text").length, 0);
  await host.close();
});
