import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { ServerToRuntimeMessage } from "@conotes/protocol";
import { StateFiles } from "../disk/stateFiles";
import { MirrorFeed } from "./mirrorFeed";
import { MirrorIndex } from "./mirrorIndex";

async function folderWith(files: Record<string, string>): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "conotes-feed-"));
  after(() => rm(folder, { recursive: true, force: true }));
  for (const [path, content] of Object.entries(files)) {
    await writeFile(join(folder, path), content);
  }
  return folder;
}

async function feedOn(
  folder: string,
  tree: string[],
  mayRead: (ownerId: string, path: string) => boolean = () => true,
): Promise<MirrorFeed> {
  const index = await MirrorIndex.open(folder, await StateFiles.load(folder));
  const feed = new MirrorFeed({
    folder,
    index,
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

const page = "---\nid: 4a7a4c1e-2f6b-4d3a-9c1e-5b6d7e8f9a0b\n---\n# New\n";

test("a page saved while a computer catches up stays in its mirror", async () => {
  const folder = await folderWith({ "a.txt": "a\n", "b.txt": "b\n" });
  const tree = ["a.txt", "b.txt"];
  const feed = await feedOn(folder, tree);
  const messages: ServerToRuntimeMessage[] = [];
  let saved = false;
  feed.attach({ runtimeId: "laptop", ownerId: "ana" }, (message) => {
    messages.push(message);
    if (saved || message.type !== "file.update") return;
    saved = true;
    feed.wrote("New.md", page, 1);
    void writeFile(join(folder, "New.md"), page);
    tree.push("New.md");
  });
  await feed.since("laptop", 0);
  assert.equal(mirrorOf(messages).get("New.md"), page);
});

test("a file rewritten while it is being sent never arrives stale", async () => {
  const folder = await folderWith({ "a.txt": "old\n" });
  let rewritten = false;
  const feed: MirrorFeed = await feedOn(folder, ["a.txt"], () => {
    if (!rewritten) {
      rewritten = true;
      feed.wrote("a.txt", "new\n", null);
    }
    return true;
  });
  const messages: ServerToRuntimeMessage[] = [];
  feed.attach({ runtimeId: "laptop", ownerId: "ana" }, (message) =>
    messages.push(message),
  );
  await feed.since("laptop", 0);
  assert.ok(rewritten);
  assert.equal(mirrorOf(messages).get("a.txt"), "new\n");
});
