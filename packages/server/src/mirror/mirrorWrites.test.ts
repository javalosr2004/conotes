import assert from "node:assert/strict";
import {
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { swapForLink, whileSwapping } from "@conotes/disk";
import { WritePause } from "../disk/writePause";
import { makeWorkspace } from "../testing/workspaceFolder";
import { MirrorFeed } from "./mirrorFeed";
import { MirrorIndex } from "./mirrorIndex";
import { MirrorWrites } from "./mirrorWrites";

const links = { skip: process.platform === "win32" };
const secret = "PRIVATE KEY";
const owner = { runtimeId: "r1", ownerId: "ben" };

class PauseThatSwaps extends WritePause {
  swap: (() => Promise<void>) | null = null;

  override async during<T>(write: () => Promise<T>): Promise<T> {
    const swap = this.swap;
    this.swap = null;
    await swap?.();
    return super.during(write);
  }
}

async function teamBesideSecrets() {
  const folder = await makeWorkspace({
    "docs/data.csv": "inside\n",
    "docs/other.csv": "inside\n",
  });
  const outside = await realpath(await mkdtemp(join(tmpdir(), "conotes-out-")));
  after(() => rm(outside, { recursive: true, force: true }));
  for (const name of ["data.csv", "other.csv"]) {
    await writeFile(join(outside, name), `${secret}\n`);
  }
  const pause = new PauseThatSwaps();
  const feed = new MirrorFeed({
    folder,
    index: new MirrorIndex(folder),
    treeFiles: () => [],
    mayRead: () => true,
    mayReadPage: () => true,
    chatsRunOn: () => new Set(),
    versionOf: () => null,
  });
  after(() => {
    feed.close();
  });
  const writes = new MirrorWrites({
    folder,
    pause,
    feed,
    wrote: () => undefined,
    rescan: () => Promise.resolve(),
  });
  const untouched = async () => {
    assert.deepEqual((await readdir(outside)).sort(), [
      "data.csv",
      "other.csv",
    ]);
    for (const name of ["data.csv", "other.csv"]) {
      assert.equal(await readFile(join(outside, name), "utf8"), `${secret}\n`);
    }
  };
  return {
    folder,
    outside,
    docs: join(folder, "docs"),
    pause,
    writes,
    untouched,
  };
}

test(
  "a team mirror write, delete or move whose folder became a link after the check is refused",
  links,
  async () => {
    const acts = [
      (writes: MirrorWrites) =>
        writes.takeIn(owner, "docs/data.csv", "forged\n", undefined),
      (writes: MirrorWrites) => writes.remove("docs/data.csv"),
      (writes: MirrorWrites) => writes.move("docs/data.csv", "taken.csv"),
    ];
    for (const act of acts) {
      const { outside, docs, pause, writes, untouched } =
        await teamBesideSecrets();
      pause.swap = () => swapForLink(docs, outside);
      await act(writes).catch(() => undefined);
      await untouched();
    }
  },
);

test(
  "team mirror deletes and moves racing a folder swap never touch anything outside",
  links,
  async () => {
    const { outside, docs, writes, untouched } = await teamBesideSecrets();
    await whileSwapping(docs, outside, async () => {
      await writes.takeIn(owner, "docs/new.csv", "forged\n", undefined);
      await writes.move("docs/new.csv", "docs/moved.csv");
      await writes.remove("docs/moved.csv");
      await writes.remove("docs/other.csv");
      await writes.move("docs/data.csv", "taken.csv");
    });
    await untouched();
  },
);
