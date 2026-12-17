import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { TestClient, pageIdAt } from "../testing/testClient";
import {
  eventually,
  makeWorkspace,
  readText,
} from "../testing/workspaceFolder";
import { reportFile } from "../testing/fakeRuntime";
import { WorkspaceHost } from "../workspace/workspaceHost";

const fast = { saveDelayMs: 20, snapshotDelayMs: 60_000 };
const never = { saveDelayMs: 600_000, snapshotDelayMs: 600_000 };

const endOfFirstBlock = (doc: {
  firstChild: { nodeSize: number } | null;
}): number => (doc.firstChild?.nodeSize ?? 2) - 1;

test("two clients typing concurrently converge", async () => {
  const folder = await makeWorkspace({ "Notes.md": "Hello\n" });
  const host = await WorkspaceHost.open(folder, fast);
  const id = pageIdAt(host, "Notes.md");
  const ana = new TestClient(host, "ana");
  const ben = new TestClient(host, "ben");
  await ana.open(id);
  await ben.open(id);
  for (let round = 0; round < 5; round += 1) {
    ana.type("a", () => 1);
    ben.type("b");
    await Promise.all([ana.push(), ben.push()]);
  }
  await Promise.all([ana.pushUntilConfirmed(), ben.pushUntilConfirmed()]);
  await ana.pushUntilConfirmed();
  assert.equal(ana.text(), ben.text());
  assert.equal(ana.text(), "aaaaaHellobbbbb");
  await host.close();
  assert.equal(
    await readText(folder, "Notes.md"),
    `---\nid: ${id}\n---\naaaaaHellobbbbb\n`,
  );
});

test("a stale version is rejected and the client rebases", async () => {
  const folder = await makeWorkspace({ "Notes.md": "One\n" });
  const host = await WorkspaceHost.open(folder, never);
  const id = pageIdAt(host, "Notes.md");
  const ana = new TestClient(host, "ana");
  const ben = new TestClient(host, "ben");
  await ana.open(id);
  await ben.open(id);
  ana.type("A");
  ben.type("B", () => 1);
  const benVersion = ben.last("page.snapshot")?.version;
  await ana.push();
  const stepsBefore = ben.messages.length;
  await ben.request({
    v: 1,
    type: "page.steps",
    pageId: id,
    version: benVersion ?? 0,
    clientId: "ben",
    steps: [
      {
        stepType: "replace",
        from: 1,
        to: 1,
        slice: { content: [{ type: "text", text: "X" }] },
      },
    ],
  });
  assert.equal(ben.messages.length, stepsBefore, "the stale batch is ignored");
  assert.equal(host.liveDoc(id)?.textContent, "OneA");
  await ben.pushUntilConfirmed();
  assert.equal(host.liveDoc(id)?.textContent, "BOneA");
  assert.equal(ana.text(), "BOneA");
  await host.close();
});

test("a crash between confirm and save loses nothing", async () => {
  const folder = await makeWorkspace({ "Notes.md": "# Notes\n\nKeep me\n" });
  const first = await WorkspaceHost.open(folder, never);
  const id = pageIdAt(first, "Notes.md");
  const ana = new TestClient(first, "ana");
  await ana.open(id);
  ana.type(" safe");
  await ana.pushUntilConfirmed();
  assert.equal(await readText(folder, "Notes.md"), "# Notes\n\nKeep me\n");
  await rm(join(folder, ".conotes", "lock"));
  await writeFile(
    join(folder, "Notes.md"),
    "# Notes\n\nKeep me\n\nAgent line\n",
  );
  const second = await WorkspaceHost.open(folder, never);
  assert.equal(
    await readText(folder, "Notes.md"),
    `---\nid: ${id}\n---\n# Notes\n\nKeep me safe\n\nAgent line\n`,
  );
  await second.close();
});

test("an agent's edit merges in while a client types", async () => {
  const folder = await makeWorkspace({
    "Plan.md": "# Plan\n\nFirst\n\nSecond\n",
  });
  const host = await WorkspaceHost.open(folder, fast);
  const id = pageIdAt(host, "Plan.md");
  const ana = new TestClient(host, "ana");
  await ana.open(id);
  ana.type("!", endOfFirstBlock);
  const agentWrite = "# Plan\n\nFirst\n\nSecond, revised\n\nThird\n";
  await writeFile(join(folder, "Plan.md"), agentWrite);
  await reportFile(host, {
    v: 1,
    type: "file.changed",
    path: "Plan.md",
    baseVersion: null,
    content: agentWrite,
  });
  assert.equal(ana.text(), "Plan!\nFirst\nSecond, revised\nThird");
  await ana.pushUntilConfirmed();
  assert.equal(host.liveDoc(id)?.textContent, "Plan!FirstSecond, revisedThird");
  const saved = await eventually(async () => {
    const text = await readText(folder, "Plan.md");
    return text.includes("Plan!") && text;
  });
  assert.equal(
    saved,
    `---\nid: ${id}\n---\n# Plan!\n\nFirst\n\nSecond, revised\n\nThird\n`,
  );
  await host.close();
});

test("a block changed live and on disk keeps both and is marked", async () => {
  const folder = await makeWorkspace({ "Plan.md": "First\n\nSecond\n" });
  const host = await WorkspaceHost.open(folder, never);
  const id = pageIdAt(host, "Plan.md");
  const ana = new TestClient(host, "ana");
  await ana.open(id);
  ana.type(" live", endOfFirstBlock);
  await ana.pushUntilConfirmed();
  await writeFile(join(folder, "Plan.md"), "First on disk\n\nSecond\n");
  await reportFile(host, {
    v: 1,
    type: "file.changed",
    path: "Plan.md",
    baseVersion: null,
    content: "First on disk\n\nSecond\n",
  });
  assert.equal(ana.text(), "First live\nFirst on disk\nSecond");
  const marked = ana.last("page.conflicts");
  assert.deepEqual(marked?.conflicts, [
    { ours: { from: 0, to: 12 }, theirs: { from: 12, to: 27 } },
  ]);
  await host.close();
});

test("a save takes in a write that the watcher has not reported yet", async () => {
  const folder = await makeWorkspace({ "Plan.md": "First\n\nSecond\n" });
  const host = await WorkspaceHost.open(folder, never);
  const id = pageIdAt(host, "Plan.md");
  const ana = new TestClient(host, "ana");
  await ana.open(id);
  ana.type(" live", endOfFirstBlock);
  await ana.pushUntilConfirmed();
  const agentWrite = "First\n\nSecond by agent\n";
  await writeFile(join(folder, "Plan.md"), agentWrite);
  await ana.request({ v: 1, type: "page.unsubscribe", pageId: id });
  const expected = `---\nid: ${id}\n---\nFirst live\n\nSecond by agent\n`;
  assert.equal(await readText(folder, "Plan.md"), expected);
  await ana.open(id);
  await reportFile(host, {
    v: 1,
    type: "file.changed",
    path: "Plan.md",
    baseVersion: null,
    content: agentWrite,
  });
  assert.equal(ana.text(), "First live\nSecond by agent");
  await host.close();
  assert.equal(await readText(folder, "Plan.md"), expected);
});

test("a client that resubscribes from its version gets only the missed steps", async () => {
  const folder = await makeWorkspace({ "Notes.md": "Hi\n" });
  const host = await WorkspaceHost.open(folder, never);
  const id = pageIdAt(host, "Notes.md");
  const ana = new TestClient(host, "ana");
  const ben = new TestClient(host, "ben");
  await ana.open(id);
  await ben.open(id);
  await ben.request({ v: 1, type: "page.unsubscribe", pageId: id });
  ana.type("!");
  await ana.pushUntilConfirmed();
  const seen = ben.messages.length;
  await ben.request({ v: 1, type: "page.subscribe", pageId: id, version: 0 });
  assert.deepEqual(
    ben.messages.slice(seen).map((message) => message.type),
    ["page.steps", "page.links", "threads.listed"],
  );
  assert.equal(ben.text(), "Hi!");
  await host.close();
});

test("subscribing while the last subscriber leaves joins the live page", async () => {
  const folder = await makeWorkspace({ "Notes.md": "Hi\n" });
  const host = await WorkspaceHost.open(folder, never);
  const id = pageIdAt(host, "Notes.md");
  const ana = new TestClient(host, "ana");
  const ben = new TestClient(host, "ben");
  await ana.open(id);
  ana.type("!");
  await ana.pushUntilConfirmed();
  ben.pageId = id;
  await Promise.all([
    ana.request({ v: 1, type: "page.unsubscribe", pageId: id }),
    ben.request({ v: 1, type: "page.subscribe", pageId: id }),
  ]);
  ben.type(" from ben");
  await ben.pushUntilConfirmed();
  assert.equal(host.liveDoc(id)?.textContent, "Hi! from ben");
  await ana.open(id);
  assert.equal(ana.text(), "Hi! from ben");
  await host.close();
});

test("while a backup holds writes, a due save and new steps wait for it", async () => {
  const folder = await makeWorkspace({ "Notes.md": "Hello\n" });
  const host = await WorkspaceHost.open(folder, fast);
  const id = pageIdAt(host, "Notes.md");
  const ana = new TestClient(host, "ana");
  await ana.open(id);
  ana.type("A");
  await ana.pushUntilConfirmed();
  let pushed = Promise.resolve(false);
  let created = Promise.resolve();
  await host.state.pause.hold(async () => {
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.equal(await readText(folder, "Notes.md"), "Hello\n");
    ana.type("B");
    pushed = ana.push();
    created = ana.request({
      v: 1,
      type: "page.create",
      pageId: randomUUID(),
      parent: null,
      title: "Later",
    });
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(host.liveDoc(id)?.textContent, "HelloA");
    assert.equal(await readText(folder, "Later.md").catch(() => null), null);
  });
  assert.ok(await pushed);
  await created;
  assert.match(await readText(folder, "Later.md"), /^---\nid: /);
  await eventually(async () =>
    (await readText(folder, "Notes.md")).endsWith("HelloAB\n"),
  );
  await host.close();
});

test("a caret from too far behind is shown as no caret instead of mapped through every step", async () => {
  const folder = await makeWorkspace({ "Notes.md": "Hello\n" });
  const host = await WorkspaceHost.open(folder, never);
  const id = pageIdAt(host, "Notes.md");
  const ana = new TestClient(host, "ana");
  const ben = new TestClient(host, "ben");
  await ana.open(id);
  await ben.open(id);
  for (let batch = 0; batch < 200; batch += 1) {
    for (const letter of "abc") ben.type(letter);
    await ben.push();
  }
  const caret = async (version: number): Promise<unknown> => {
    await ana.request({
      v: 1,
      type: "presence.update",
      pageId: id,
      version,
      selection: { anchor: 1, head: 1 },
    });
    return ben
      .last("presence.changed")
      ?.peers.find((peer) => peer.clientId === "ana")?.selection;
  };
  assert.equal(await caret(0), null);
  assert.deepEqual(await caret(102), { anchor: 1, head: 1 });
  await host.close();
});
