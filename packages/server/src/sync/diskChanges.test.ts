import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { TestClient, pageIdAt } from "../testing/testClient";
import {
  eventually,
  makeWorkspace,
  readText,
} from "../testing/workspaceFolder";
import { WorkspaceHost } from "../workspace/workspaceHost";

const never = { saveDelayMs: 600_000, snapshotDelayMs: 600_000 };

async function writeOutside(
  host: WorkspaceHost,
  folder: string,
  path: string,
  content: string,
): Promise<void> {
  await writeFile(join(folder, path), content);
  await host.receive({
    v: 1,
    type: "file.changed",
    path,
    baseVersion: null,
    content,
  });
}

test("reverting a file outside CoNotes takes the old text back in", async () => {
  const original = "# List\n\nFirst book\n";
  const folder = await makeWorkspace({ "List.md": original });
  const host = await WorkspaceHost.open(folder, never);
  const ana = new TestClient(host, "ana");
  await ana.open(pageIdAt(host, "List.md"));
  await writeOutside(host, folder, "List.md", `${original}\nBBB paragraph\n`);
  assert.match(ana.text(), /BBB/);
  await writeOutside(host, folder, "List.md", original);
  assert.doesNotMatch(ana.text(), /BBB/);
  ana.type("!");
  await ana.pushUntilConfirmed();
  await host.close();
  assert.doesNotMatch(await readText(folder, "List.md"), /BBB/);
});

test("steady typing still saves within the longest wait", async () => {
  const folder = await makeWorkspace({ "Draft.md": "Start\n" });
  const host = await WorkspaceHost.open(folder, {
    saveDelayMs: 300,
    saveMaxWaitMs: 400,
    snapshotDelayMs: 600_000,
  });
  const ana = new TestClient(host, "ana");
  await ana.open(pageIdAt(host, "Draft.md"));
  const started = Date.now();
  let saved = false;
  while (Date.now() - started < 1500 && !saved) {
    ana.type("x");
    await ana.pushUntilConfirmed();
    await sleep(60);
    saved = (await readText(folder, "Draft.md")).includes("x");
  }
  assert.ok(saved, "the page saved while typing never paused");
  await host.close();
});

test("steady typing still takes a history snapshot within the longest wait", async () => {
  const folder = await makeWorkspace({ "Draft.md": "Start\n" });
  const host = await WorkspaceHost.open(folder, {
    saveDelayMs: 600_000,
    snapshotDelayMs: 300,
    snapshotMaxWaitMs: 400,
  });
  const ana = new TestClient(host, "ana");
  await ana.open(pageIdAt(host, "Draft.md"));
  const added = await eventually(async () => {
    ana.type("y");
    await ana.pushUntilConfirmed();
    await sleep(60);
    return ana.messages.some((message) => message.type === "history.added");
  });
  assert.ok(added);
  await host.close();
});
