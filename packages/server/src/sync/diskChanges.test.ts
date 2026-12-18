import assert from "node:assert/strict";
import { renameSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { TestClient, pageIdAt } from "../testing/testClient";
import {
  eventually,
  makeWorkspace,
  readText,
} from "../testing/workspaceFolder";
import {
  fakeRuntimeKey,
  fakeRuntimeStatus,
  reportFile,
} from "../testing/fakeRuntime";
import { listTrash } from "../pages/trash";
import { statePath } from "../workspace/workspaceFolder";
import { WorkspaceHost } from "../workspace/workspaceHost";

const never = { saveDelayMs: 600_000, snapshotDelayMs: 600_000 };

async function writeOutside(
  host: WorkspaceHost,
  folder: string,
  path: string,
  content: string,
): Promise<void> {
  await writeFile(join(folder, path), content);
  await reportFile(host, {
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

async function removeOutside(
  host: WorkspaceHost,
  folder: string,
  path: string,
): Promise<void> {
  await rm(join(folder, path));
  await reportFile(host, { v: 1, type: "file.removed", path });
}

const shapes: [string, string][] = [
  ["without an id", "# Notes\n\nKeep me\n"],
  [
    "with an id",
    "---\nid: 0b4c3c52-5a0e-4c37-8b8e-1d2f6f0a9e11\n---\n# Notes\n\nKeep me\n",
  ],
];

for (const [kind, original] of shapes) {
  test(`a page ${kind} deleted and made again keeps its live edits`, async () => {
    const folder = await makeWorkspace({ "Notes.md": original });
    const host = await WorkspaceHost.open(folder, never);
    const id = pageIdAt(host, "Notes.md");
    const ana = new TestClient(host, "ana");
    await ana.open(id);
    ana.type(" live");
    await ana.pushUntilConfirmed();
    await removeOutside(host, folder, "Notes.md");
    assert.equal(pageIdAt(host, "Notes.md"), id, "the tab keeps its page");
    await writeOutside(host, folder, "Notes.md", original);
    assert.equal(pageIdAt(host, "Notes.md"), id);
    ana.type(" again");
    await ana.pushUntilConfirmed();
    await host.close();
    const saved = await readText(folder, "Notes.md");
    assert.match(saved, /Keep me live again/);
    assert.ok(!ana.messages.some((message) => message.type === "page.gone"));
  });
}

test("a page that stays deleted keeps unsaved edits in the trash", async () => {
  const folder = await makeWorkspace({ "Notes.md": "# Notes\n\nKeep me\n" });
  const host = await WorkspaceHost.open(folder, {
    ...never,
    missingGraceMs: 50,
  });
  const ana = new TestClient(host, "ana");
  await ana.open(pageIdAt(host, "Notes.md"));
  ana.type(" unsaved");
  await ana.pushUntilConfirmed();
  await removeOutside(host, folder, "Notes.md");
  const gone = await eventually(() =>
    ana.messages.find((message) => message.type === "page.gone"),
  );
  assert.equal(gone.keptInTrash, true);
  await host.idle();
  assert.equal(host.entries().length, 0);
  const [item] = await listTrash(folder);
  assert.ok(item);
  const kept = await readFile(
    statePath(folder, "trash", item.id, "files", "Notes.md"),
    "utf8",
  );
  assert.match(kept, /unsaved/);
  await host.close();
  await assert.rejects(readText(folder, "Notes.md"));
});

test("a deleted page with nothing unsaved is announced as gone", async () => {
  const folder = await makeWorkspace({ "Notes.md": "# Notes\n" });
  const host = await WorkspaceHost.open(folder, {
    ...never,
    missingGraceMs: 50,
  });
  const ana = new TestClient(host, "ana");
  await ana.open(pageIdAt(host, "Notes.md"));
  await removeOutside(host, folder, "Notes.md");
  const gone = await eventually(() =>
    ana.messages.find((message) => message.type === "page.gone"),
  );
  assert.equal(gone.keptInTrash, false);
  assert.equal((await listTrash(folder)).length, 0);
  await host.close();
});

test("a trailing space is left out of the file but kept while typing", async () => {
  const folder = await makeWorkspace({ "Notes.md": "Keep me\n\nOther\n" });
  const host = await WorkspaceHost.open(folder, {
    saveDelayMs: 10,
    snapshotDelayMs: 600_000,
  });
  const id = pageIdAt(host, "Notes.md");
  const ana = new TestClient(host, "ana");
  await ana.open(id);
  ana.type(" ", (doc) => (doc.firstChild?.nodeSize ?? 2) - 1);
  await ana.pushUntilConfirmed();
  const saved = await eventually(async () => {
    const text = await readText(folder, "Notes.md");
    return text.includes("id:") ? text : null;
  });
  assert.equal(saved, `---\nid: ${id}\n---\nKeep me\n\nOther\n`);
  await writeOutside(
    host,
    folder,
    "Notes.md",
    `---\nid: ${id}\n---\nKeep me\n\nOther, edited\n`,
  );
  assert.equal(ana.text(), "Keep me \nOther, edited");
  await host.close();
});

const midSaveWriters: Record<string, (path: string, text: string) => void> = {
  "in place": (path, text) => {
    writeFileSync(path, text);
  },
  "by renaming a new file over it": (path, text) => {
    writeFileSync(`${path}.tmp`, text);
    renameSync(`${path}.tmp`, path);
  },
};

for (const [how, writeMidSave] of Object.entries(midSaveWriters)) {
  test(`a save gives way to a write that lands ${how} just before it replaces the file`, async () => {
    const original = "# Notes\n\nKeep me\n";
    const folder = await makeWorkspace({ "Notes.md": original });
    const host = await WorkspaceHost.open(folder, never);
    const ana = new TestClient(host, "ana");
    await ana.open(pageIdAt(host, "Notes.md"));
    let agentWrote = false;
    const computer = host.attachRuntime(
      { userId: "local", name: "You" },
      {
        send: (message) => {
          if (message.type !== "file.update" || agentWrote) return;
          agentWrote = true;
          writeMidSave(join(folder, "Notes.md"), `${original}\nAgent line\n`);
        },
        drained: () => Promise.resolve(),
      },
    );
    await computer.receive({
      v: 1,
      type: "runtime.hello",
      runtimeId: "test-computer",
      publicKey: fakeRuntimeKey,
      status: fakeRuntimeStatus,
    });
    ana.type(" live");
    await ana.pushUntilConfirmed();
    await host.close();
    assert.ok(agentWrote);
    const saved = await readText(folder, "Notes.md");
    assert.match(saved, /Keep me live/);
    assert.match(saved, /Agent line/);
  });
}

test("a plain file rewritten on disk gets a new version in the tree", async () => {
  const folder = await makeWorkspace({
    "Space.md": "# Space\n\n![Map](Space/map.svg)\n",
    "Space/notes.txt": "notes\n",
  });
  const host = await WorkspaceHost.open(folder, never);
  const ana = new TestClient(host, "ana");
  const versionOf = (): string | undefined =>
    ana
      .of("tree.changed")
      .flatMap((message) => message.changes)
      .flatMap((change) =>
        change.kind === "upserted" && change.entry.path === "Space/map.svg"
          ? [change.entry.version ?? ""]
          : [],
      )
      .at(-1);
  await writeOutside(host, folder, "Space/map.svg", '<svg width="100%"/>');
  const first = versionOf();
  assert.ok(first, "the new file is listed with a version");
  await sleep(5);
  await writeOutside(
    host,
    folder,
    "Space/map.svg",
    '<svg viewBox="0 0 1200 700" width="1200" height="700"/>',
  );
  const second = versionOf();
  assert.ok(second !== undefined && second !== first, "a rewrite is announced");
  await host.close();
});
