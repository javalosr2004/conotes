import assert from "node:assert/strict";
import { test } from "node:test";
import { TestClient, pageIdAt } from "../testing/testClient";
import { makeWorkspace } from "../testing/workspaceFolder";
import { WorkspaceHost } from "./workspaceHost";

const never = { saveDelayMs: 600_000, snapshotDelayMs: 600_000 };

test("one tab can follow at most 32 pages", async () => {
  const files: Record<string, string> = {};
  for (let index = 0; index < 33; index += 1) {
    files[`Page ${index}.md`] = `Page ${index}\n`;
  }
  const folder = await makeWorkspace(files);
  const host = await WorkspaceHost.open(folder, never);
  const ana = new TestClient(host, "ana");
  for (let index = 0; index < 32; index += 1) {
    await ana.open(pageIdAt(host, `Page ${index}.md`));
  }
  await ana.open(pageIdAt(host, "Page 0.md"));
  await assert.rejects(ana.open(pageIdAt(host, "Page 32.md")), {
    code: "too-large",
  });
  await host.close();
});

test("a tab id joining again replaces the older tab of the same person", async () => {
  const folder = await makeWorkspace({ "Notes.md": "Hi\n" });
  const host = await WorkspaceHost.open(folder, never);
  const first = new TestClient(host, "ana");
  await first.open(pageIdAt(host, "Notes.md"));
  const second = new TestClient(host, "ana");
  await second.joined;
  assert.equal(first.closed, true);
  assert.equal(second.joinError, null);
  await assert.rejects(
    host.join({
      clientId: "ana",
      userId: "someone else",
      name: "Someone",
      send: () => undefined,
    }),
    { code: "forbidden" },
  );
  await host.close();
});

test("kept steps are bounded by size, so a far-behind tab gets a snapshot", async () => {
  const folder = await makeWorkspace({ "Notes.md": "Hi\n" });
  const host = await WorkspaceHost.open(folder, never);
  const id = pageIdAt(host, "Notes.md");
  const ana = new TestClient(host, "ana");
  await ana.open(id);
  const big = "x".repeat(900_000);
  for (let round = 0; round < 6; round += 1) {
    ana.type(big, () => 1);
    await ana.pushUntilConfirmed();
    const state = ana.editor();
    ana.state = state.apply(state.tr.delete(1, 1 + big.length));
    await ana.pushUntilConfirmed();
  }
  const ben = new TestClient(host, "ben");
  ben.pageId = id;
  await ben.request({ v: 1, type: "page.subscribe", pageId: id, version: 0 });
  assert.equal(ben.last("page.snapshot")?.pageId, id);
  await host.close();
});
