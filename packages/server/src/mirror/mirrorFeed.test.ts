import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import type { ServerToRuntimeMessage } from "@conotes/protocol";
import { MirrorFeed } from "./mirrorFeed";
import { MirrorIndex } from "./mirrorIndex";

async function folderWith(files: Record<string, string>): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "conotes-feed-"));
  after(() => rm(folder, { recursive: true, force: true }));
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(folder, path)), { recursive: true });
    await writeFile(join(folder, path), content);
  }
  return folder;
}

function feedOn(
  folder: string,
  tree: string[],
  mayRead: (ownerId: string, path: string) => boolean = () => true,
): MirrorFeed {
  const feed = new MirrorFeed({
    folder,
    index: new MirrorIndex(folder),
    treeFiles: () => tree,
    mayRead,
    mayReadPage: () => true,
    chatsRunOn: () => new Set(),
    versionOf: () => null,
  });
  after(() => {
    feed.close();
  });
  return feed;
}

function mirrorOf(
  messages: readonly ServerToRuntimeMessage[],
): Map<string, string> {
  const files = new Map<string, string>();
  for (const message of messages) {
    if (message.type === "file.update") {
      if (message.content === null) files.delete(message.path);
      else files.set(message.path, message.content);
    } else if (message.type === "mirror.caughtUp") {
      const present = new Set(message.paths);
      for (const path of files.keys()) {
        if (!present.has(path)) files.delete(path);
      }
    }
  }
  return files;
}

const laptop = { runtimeId: "laptop", ownerId: "ana" };

function attach(
  feed: MirrorFeed,
  send: (message: ServerToRuntimeMessage) => void,
  owner = laptop,
): void {
  feed.attach(owner, { send, drained: () => Promise.resolve() });
}

function feedInto(feed: MirrorFeed): ServerToRuntimeMessage[] {
  const messages: ServerToRuntimeMessage[] = [];
  attach(feed, (message) => messages.push(message));
  return messages;
}

const page = "---\nid: 4a7a4c1e-2f6b-4d3a-9c1e-5b6d7e8f9a0b\n---\n# New\n";

test("a page saved while a computer catches up stays in its mirror", async () => {
  const folder = await folderWith({ "a.txt": "a\n", "b.txt": "b\n" });
  const tree = ["a.txt", "b.txt"];
  const feed = feedOn(folder, tree);
  const messages: ServerToRuntimeMessage[] = [];
  let saved = false;
  attach(feed, (message) => {
    messages.push(message);
    if (saved || message.type !== "file.update") return;
    saved = true;
    feed.wrote("New.md", page, 1);
    void writeFile(join(folder, "New.md"), page);
    tree.push("New.md");
  });
  await feed.since(laptop, 0, null);
  assert.equal(mirrorOf(messages).get("New.md"), page);
});

test("a file rewritten while it is being sent never arrives stale", async () => {
  const folder = await folderWith({ "a.txt": "old\n" });
  let rewritten = false;
  const feed: MirrorFeed = feedOn(folder, ["a.txt"], () => {
    if (!rewritten) {
      rewritten = true;
      feed.wrote("a.txt", "new\n", null);
    }
    return true;
  });
  const messages = feedInto(feed);
  await feed.since(laptop, 0, null);
  assert.ok(rewritten);
  assert.equal(mirrorOf(messages).get("a.txt"), "new\n");
});

function caughtUpOf(messages: readonly ServerToRuntimeMessage[]): {
  seq: number;
  epoch: string;
} {
  const last = messages.findLast((m) => m.type === "mirror.caughtUp");
  assert.ok(last?.type === "mirror.caughtUp");
  return { seq: last.seq, epoch: last.epoch };
}

function updated(messages: readonly ServerToRuntimeMessage[]): string[] {
  return messages.flatMap((m) => (m.type === "file.update" ? [m.path] : []));
}

test("a restarted server, even on a restored or rolled-back folder, sends a mirror everything again", async () => {
  const folder = await folderWith({ "notes.txt": "first\n" });
  const first = feedOn(folder, ["notes.txt"]);
  const seen = feedInto(first);
  await first.since(laptop, 0, null);
  for (let change = 0; change < 50; change += 1) {
    first.wrote("scratch.txt", String(change), null);
  }
  await first.since(laptop, 0, null);
  const mirror = caughtUpOf(seen);
  first.close();
  assert.deepEqual(await readdir(join(folder, ".conotes")).catch(() => []), []);

  await writeFile(join(folder, "notes.txt"), "changed on the server\n");
  const restarted = feedOn(folder, ["notes.txt"]);
  const resent = feedInto(restarted);
  await restarted.since(laptop, mirror.seq, mirror.epoch);
  assert.deepEqual(updated(resent), ["notes.txt"]);
  assert.notEqual(caughtUpOf(resent).epoch, mirror.epoch);
});

test("a mirror up to date with this server is sent nothing, and one claiming to be ahead is sent everything", async () => {
  const folder = await folderWith({ "notes.txt": "first\n" });
  const feed = feedOn(folder, ["notes.txt"]);
  const messages = feedInto(feed);
  await feed.since(laptop, 0, null);
  const mirror = caughtUpOf(messages);
  messages.length = 0;
  await feed.since(laptop, mirror.seq, mirror.epoch);
  assert.deepEqual(updated(messages), []);
  await feed.since(laptop, mirror.seq + 1000, mirror.epoch);
  assert.deepEqual(updated(messages), ["notes.txt"]);
});

test("a mirror gets the chats run on its computer but never anyone's job files", async () => {
  const ran = "6f1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
  const other = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
  const folder = await folderWith({
    "notes.txt": "first\n",
    ".conotes/order.json": "{}\n",
    [`.conotes/chats/${ran}.jsonl`]: "{}\n",
    [`.conotes/chats/${other}.jsonl`]: "{}\n",
    ".conotes/jobs/Morning digest.md":
      "---\nowner: ben\nwebhook: k3Jd8sLq0Zp2Xw9a\n---\nSummarize.\n",
  });
  const feed = new MirrorFeed({
    folder,
    index: new MirrorIndex(folder),
    treeFiles: () => ["notes.txt"],
    mayRead: () => true,
    mayReadPage: () => true,
    chatsRunOn: () => new Set([ran]),
    versionOf: () => null,
  });
  after(() => {
    feed.close();
  });
  const messages = feedInto(feed);
  await feed.since(laptop, 0, null);
  assert.deepEqual([...mirrorOf(messages).keys()].toSorted(), [
    `.conotes/chats/${ran}.jsonl`,
    ".conotes/order.json",
    "notes.txt",
  ]);
});

test("each person on a computer gets a mirror of only what they may open, kept current as access changes", async () => {
  const folder = await folderWith({
    "Plan.md": "# Plan\n",
    "Secret.md": "# Secret\n",
  });
  const readers = new Map([
    ["ana", new Set(["Plan.md", "Secret.md"])],
    ["ben", new Set(["Plan.md", "Secret.md"])],
  ]);
  const feed = feedOn(
    folder,
    ["Plan.md", "Secret.md"],
    (ownerId, path) => readers.get(ownerId)?.has(path) === true,
  );
  const ben = { runtimeId: "laptop", ownerId: "ben" };
  const toAna: ServerToRuntimeMessage[] = [];
  const toBen: ServerToRuntimeMessage[] = [];
  attach(feed, (message) => toAna.push(message));
  attach(feed, (message) => toBen.push(message), ben);
  readers.get("ben")?.delete("Secret.md");
  await feed.since(laptop, 0, null);
  await feed.since(ben, 0, null);
  assert.deepEqual([...mirrorOf(toAna).keys()].toSorted(), [
    "Plan.md",
    "Secret.md",
  ]);
  assert.deepEqual([...mirrorOf(toBen).keys()], ["Plan.md"]);
  readers.get("ben")?.add("Secret.md");
  await feed.accessChanged("ben");
  assert.deepEqual([...mirrorOf(toBen).keys()].toSorted(), [
    "Plan.md",
    "Secret.md",
  ]);
  readers.get("ben")?.delete("Plan.md");
  await feed.accessChanged("ben");
  assert.deepEqual([...mirrorOf(toBen).keys()], ["Secret.md"]);
  assert.deepEqual([...mirrorOf(toAna).keys()].toSorted(), [
    "Plan.md",
    "Secret.md",
  ]);
  feed.detachMirror(ben);
  await feed.since(ben, 0, null);
  assert.deepEqual([...mirrorOf(toBen).keys()], ["Secret.md"]);
});

test("a file found while resending another reaches every mirror", async () => {
  const folder = await folderWith({ "notes.txt": "server\n" });
  const tree = ["notes.txt"];
  const feed = feedOn(folder, tree);
  const desk = { runtimeId: "desk", ownerId: "ana" };
  const toLaptop = feedInto(feed);
  const toDesk: ServerToRuntimeMessage[] = [];
  attach(feed, (message) => toDesk.push(message), desk);
  await feed.since(laptop, 0, null);
  await feed.since(desk, 0, null);
  await writeFile(join(folder, "photo (conflict).txt"), "laptop's copy\n");
  tree.push("photo (conflict).txt");
  await feed.resend(laptop, "notes.txt");
  for (const messages of [toLaptop, toDesk]) {
    assert.equal(
      mirrorOf(messages).get("photo (conflict).txt"),
      "laptop's copy\n",
    );
  }
});
