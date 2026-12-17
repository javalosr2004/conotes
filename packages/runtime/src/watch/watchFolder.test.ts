import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  readdir,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { RuntimeToServerMessage } from "@conotes/protocol";
import { hashText } from "./folderState";
import { heldTextLimit } from "./knownFiles";
import { watchFolder } from "./watchFolder";

const id = "4a7a4c1e-2f6b-4d3a-9c1e-5b6d7e8f9a0b";

test("the watcher reports changes with the page they replaced, moves and removals but not the server's writes", async () => {
  const folder = await mkdtemp(join(tmpdir(), "conotes-watch-"));
  after(() => rm(folder, { recursive: true, force: true }));
  await writeFile(join(folder, "Plan.md"), `---\nid: ${id}\n---\nPlan\n`);
  await writeFile(join(folder, ".gitignore"), "build\n");
  const messages: RuntimeToServerMessage[] = [];
  const watcher = await watchFolder(
    folder,
    (message) => {
      messages.push(message);
    },
    20,
  );
  after(() => {
    watcher.close();
  });

  const serverCopy = `---\nid: ${id}\n---\nPlan by server\n`;
  watcher.serverWrote({
    v: 1,
    type: "file.update",
    seq: 1,
    path: "Plan.md",
    content: serverCopy,
    version: 7,
  });
  await writeFile(join(folder, "Plan.md"), serverCopy);
  await mkdir(join(folder, "build"));
  await writeFile(join(folder, "build", "out.js"), "x");
  await writeFile(join(folder, ".conotes-note"), "x");
  await watcher.settled();
  assert.deepEqual(messages, []);

  await writeFile(join(folder, "Plan.md"), `${serverCopy}\nAgent line\n`);
  await watcher.settled();
  assert.deepEqual(messages.splice(0), [
    {
      v: 1,
      type: "file.changed",
      path: "Plan.md",
      baseVersion: 7,
      content: `${serverCopy}\nAgent line\n`,
      before: serverCopy,
      baseSha256: hashText(serverCopy),
    },
  ]);

  await mkdir(join(folder, "Archive"));
  await rename(join(folder, "Plan.md"), join(folder, "Archive", "Plan.md"));
  await watcher.settled();
  assert.deepEqual(messages.splice(0), [
    { v: 1, type: "file.moved", from: "Plan.md", to: "Archive/Plan.md" },
  ]);

  await rm(join(folder, "Archive"), { recursive: true });
  await watcher.settled();
  assert.deepEqual(messages.splice(0), [
    { v: 1, type: "file.removed", path: "Archive/Plan.md" },
  ]);
});

test("a write the mirror makes is never seen half done, even when the disk is slow", async () => {
  const folder = await mkdtemp(join(tmpdir(), "conotes-watch-"));
  after(() => rm(folder, { recursive: true, force: true }));
  const page = `---\nid: ${id}\n---\n`;
  await writeFile(join(folder, "Untitled.md"), page);
  const messages: RuntimeToServerMessage[] = [];
  const watcher = await watchFolder(
    folder,
    (message) => {
      messages.push(message);
    },
    20,
  );
  after(() => {
    watcher.close();
  });
  const update = (content: string | null) => ({
    v: 1 as const,
    type: "file.update" as const,
    seq: 1,
    path: "Untitled.md",
    content,
    version: null,
  });
  await watcher.writing(async () => {
    watcher.serverWrote(update(null));
    await rm(join(folder, "Untitled.md"));
    watcher.serverWrote(update(page));
    await sleep(200);
    await writeFile(join(folder, "Untitled.md"), page);
  });
  await watcher.settled();
  assert.deepEqual(messages, []);
});

test("steady writes in .conotes neither hold back a page's change nor go unreported", async () => {
  const folder = await mkdtemp(join(tmpdir(), "conotes-watch-"));
  after(() => rm(folder, { recursive: true, force: true }));
  await mkdir(join(folder, ".conotes", "log"), { recursive: true });
  await writeFile(join(folder, "Plan.md"), `---\nid: ${id}\n---\nPlan\n`);
  const messages: RuntimeToServerMessage[] = [];
  const watcher = await watchFolder(
    folder,
    (message) => {
      messages.push(message);
    },
    150,
  );
  after(() => {
    watcher.close();
  });
  const quietAt = Date.now() + 1100;
  const busy = (async () => {
    for (let line = 0; Date.now() < quietAt; line += 1) {
      await writeFile(join(folder, ".conotes", "log", "x.jsonl"), `${line}\n`);
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
  })();
  await new Promise((resolve) => setTimeout(resolve, 50));
  await writeFile(join(folder, "Plan.md"), `---\nid: ${id}\n---\nPlan 2\n`);
  await new Promise((resolve) => setTimeout(resolve, 1000));
  const types = messages.map((message) => message.type);
  await busy;
  assert.ok(types.includes("file.changed"), "the page's change waited");
  assert.ok(types.includes("state.changed"), "the state changes waited");
});

test("a write in .conotes is reported by the time the watcher has settled", async () => {
  const folder = await mkdtemp(join(tmpdir(), "conotes-watch-"));
  after(() => rm(folder, { recursive: true, force: true }));
  await mkdir(join(folder, ".conotes", "log"), { recursive: true });
  const messages: RuntimeToServerMessage[] = [];
  const watcher = await watchFolder(
    folder,
    (message) => {
      messages.push(message);
    },
    1000,
  );
  after(() => {
    watcher.close();
  });
  await writeFile(join(folder, ".conotes", "log", "x.jsonl"), "agent\n");
  await watcher.settled();
  assert.ok(messages.some((message) => message.type === "state.changed"));
});

test("a change says the file was new with a null before, and leaves before out when the file was too large to keep", async () => {
  const folder = await mkdtemp(join(tmpdir(), "conotes-watch-"));
  after(() => rm(folder, { recursive: true, force: true }));
  const large = "x".repeat(heldTextLimit + 1);
  await writeFile(join(folder, "export.csv"), large);
  await writeFile(join(folder, "notes.txt"), "kept\n");
  const messages: RuntimeToServerMessage[] = [];
  const watcher = await watchFolder(
    folder,
    (message) => {
      messages.push(message);
    },
    20,
  );
  after(() => {
    watcher.close();
  });
  await writeFile(join(folder, "export.csv"), `${large}y`);
  await writeFile(join(folder, "notes.txt"), "changed\n");
  await writeFile(join(folder, "new.txt"), "new\n");
  await watcher.settled();
  const changes = new Map(
    messages.flatMap((message) =>
      message.type === "file.changed" ? [[message.path, message]] : [],
    ),
  );
  assert.equal("before" in (changes.get("export.csv") ?? {}), false);
  assert.equal(changes.get("export.csv")?.baseSha256, hashText(large));
  assert.equal(changes.get("notes.txt")?.before, "kept\n");
  assert.equal(changes.get("notes.txt")?.baseSha256, hashText("kept\n"));
  assert.equal(changes.get("new.txt")?.before, null);
  assert.equal(changes.get("new.txt")?.baseSha256, null);
  assert.deepEqual(watcher.runtimeWrote("export.csv", "small"), {
    version: null,
    baseSha256: hashText(`${large}y`),
  });
  assert.deepEqual(watcher.runtimeWrote("export.csv", "smaller"), {
    version: null,
    before: "small",
    baseSha256: hashText("small"),
  });
  assert.deepEqual(watcher.runtimeWrote("other.txt", "x"), {
    version: null,
    before: null,
    baseSha256: null,
  });
});

test(
  "waiting for the watcher to settle ends when it closes and leaves no marker",
  { timeout: 10_000 },
  async () => {
    const folder = await mkdtemp(join(tmpdir(), "conotes-watch-"));
    after(() => rm(folder, { recursive: true, force: true }));
    const watcher = await watchFolder(folder, () => undefined, 20);
    const settling = watcher.settled();
    watcher.close();
    await settling;
    await watcher.settled();
    assert.deepEqual(await readdir(join(folder, ".conotes", "tmp")), []);
  },
);

test("settling waits for a file being written to go quiet before reading it", async () => {
  const folder = await mkdtemp(join(tmpdir(), "conotes-watch-"));
  after(() => rm(folder, { recursive: true, force: true }));
  await writeFile(join(folder, "Plan.md"), "Draft\n");
  const contents: string[] = [];
  const watcher = await watchFolder(
    folder,
    (message) => {
      if (message.type === "file.changed") contents.push(message.content);
    },
    1000,
  );
  after(() => {
    watcher.close();
  });
  await writeFile(join(folder, "Plan.md"), "");
  const settling = watcher.settled();
  await sleep(100);
  await writeFile(join(folder, "Plan.md"), "Done\n");
  await settling;
  assert.deepEqual(contents, ["Done\n"]);
});

test("an empty folder deleted outside the app is reported only by a watcher that reports folders", async () => {
  const folder = await mkdtemp(join(tmpdir(), "conotes-watch-"));
  after(() => rm(folder, { recursive: true, force: true }));
  await mkdir(join(folder, "Drafts", "Old"), { recursive: true });
  await mkdir(join(folder, "build"));
  await writeFile(join(folder, ".gitignore"), "build\n");
  const reports = async (folders: boolean) => {
    const messages: RuntimeToServerMessage[] = [];
    const watcher = await watchFolder(
      folder,
      (message) => {
        messages.push(message);
      },
      20,
      { reportsFolders: folders },
    );
    return { messages, watcher };
  };
  const local = await reports(true);
  after(() => {
    local.watcher.close();
  });
  await mkdir(join(folder, "Later"));
  await local.watcher.settled();
  await rm(join(folder, "Drafts"), { recursive: true });
  await rm(join(folder, "Later"), { recursive: true });
  await rm(join(folder, "build"), { recursive: true });
  await local.watcher.settled();
  const removed = new Set(
    local.messages.map((message) =>
      message.type === "file.removed" ? message.path : message.type,
    ),
  );
  assert.deepEqual(
    [...removed].filter((path) => !path.startsWith("Drafts/")).sort(),
    ["Drafts", "Later"],
  );
  await mkdir(join(folder, "Again"));
  const mirror = await reports(false);
  after(() => {
    mirror.watcher.close();
  });
  await rm(join(folder, "Again"), { recursive: true });
  await mirror.watcher.settled();
  assert.deepEqual(mirror.messages, []);
});
