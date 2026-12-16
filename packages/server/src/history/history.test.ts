import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { StateFiles } from "../disk/stateFiles";
import { TestClient, pageIdAt } from "../testing/testClient";
import {
  eventually,
  makeWorkspace,
  readText,
} from "../testing/workspaceFolder";
import { WorkspaceHost } from "../workspace/workspaceHost";
import { PageHistory } from "./pageHistory";

test("versions are listed, read and restored as normal steps", async () => {
  const folder = await makeWorkspace({ "Plan.md": "# Plan\n\nDraft\n" });
  const host = await WorkspaceHost.open(folder, {
    saveDelayMs: 20,
    snapshotDelayMs: 600_000,
  });
  const id = pageIdAt(host, "Plan.md");
  const ana = new TestClient(host, "ana");
  const ben = new TestClient(host, "ben");
  await ana.open(id);
  ana.type(" one");
  await ana.pushUntilConfirmed();
  await ana.request({ v: 1, type: "page.unsubscribe", pageId: id });
  const added = ben.last("history.added");
  assert.equal(added?.pageId, id);
  assert.equal(added.entry.by, "local");
  await ana.open(id);
  await ben.open(id);
  ana.type(" two");
  await ana.pushUntilConfirmed();
  await ana.request({ v: 1, type: "history.list", pageId: id });
  const entries = ana.last("history.listed")?.entries ?? [];
  assert.deepEqual(entries, [added.entry]);
  await ana.request({
    v: 1,
    type: "history.read",
    pageId: id,
    entryId: added.entry.id,
  });
  const version = ana.last("history.version");
  assert.deepEqual(JSON.parse(JSON.stringify(version?.doc.content)), [
    {
      type: "heading",
      attrs: { level: 1 },
      content: [{ type: "text", text: "Plan" }],
    },
    { type: "paragraph", content: [{ type: "text", text: "Draft one" }] },
  ]);
  const before = ben.messages.length;
  await ana.request({
    v: 1,
    type: "history.restore",
    pageId: id,
    entryId: added.entry.id,
  });
  const kept = ben.last("history.added");
  assert.notEqual(kept?.entry.id, added.entry.id);
  await ana.request({
    v: 1,
    type: "history.read",
    pageId: id,
    entryId: kept?.entry.id ?? "",
  });
  assert.match(
    JSON.stringify(ana.last("history.version")?.doc),
    /Draft one two/,
  );
  assert.ok(
    ben.messages.slice(before).some((message) => message.type === "page.steps"),
  );
  assert.equal(ben.text(), "Plan\nDraft one");
  assert.equal(ana.text(), "Plan\nDraft one");
  await eventually(async () =>
    (await readText(folder, "Plan.md")).endsWith("Draft one\n"),
  );
  await assert.rejects(
    ana.request({ v: 1, type: "history.read", pageId: id, entryId: "../../x" }),
    /does not exist/,
  );
  await host.close();
});

test("a turn's snapshot is kept even when the page did not change since the last one", async () => {
  const folder = await mkdtemp(join(tmpdir(), "conotes-history-"));
  const history = new PageHistory(await StateFiles.load(folder));
  const pageId = randomUUID();
  const turn = { chatId: randomUUID(), turnId: randomUUID() };
  await history.snapshot(pageId, 1, "Same.\n", "local");
  assert.equal(await history.snapshot(pageId, 1, "Same.\n", "local"), null);
  const kept = await history.snapshot(pageId, 1, "Same.\n", "local", turn);
  assert.deepEqual(kept?.turn, turn);
  const kinds = (await history.list(pageId)).map((entry) => entry.kind);
  assert.deepEqual(kinds, ["snapshot", "turn"]);
});
