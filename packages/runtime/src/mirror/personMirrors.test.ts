import assert from "node:assert/strict";
import { mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { RuntimeToServerMessage } from "@conotes/protocol";
import { Mirror } from "./mirror";
import { PersonMirrors, withMirror } from "./personMirrors";

const epoch = "1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d";

async function people(sent: RuntimeToServerMessage[]): Promise<{
  root: string;
  stateRoot: string;
  mirrors: PersonMirrors;
}> {
  const home = await mkdtemp(join(tmpdir(), "conotes-people-"));
  after(() => rm(home, { recursive: true, force: true }));
  const root = join(home, "people", "box");
  const stateRoot = join(home, "mirrors", "box");
  const mirrors = new PersonMirrors({
    root,
    stateRoot,
    open: (userId, folder, stateFolder) =>
      Mirror.open({
        folder,
        stateFolder,
        send: (message) => sent.push(withMirror(message, userId)),
        fetchFile: () => Promise.reject(new Error("no fetching here")),
        uploadFile: (path) => Promise.resolve(path),
        settleMs: 20,
      }),
  });
  after(() => mirrors.close());
  return { root, stateRoot, mirrors };
}

async function modeOf(path: string): Promise<number> {
  return (await stat(path)).mode & 0o777;
}

test("a person's mirror opens on first use in private folders, catches up, and is gone when dropped", async () => {
  const sent: RuntimeToServerMessage[] = [];
  const { root, stateRoot, mirrors } = await people(sent);
  const ben = await mirrors.open("ben");
  assert.equal(ben.folder, join(root, "ben"));
  assert.equal(await mirrors.open("ben"), ben);
  assert.equal(await modeOf(join(root, "ben")), 0o700);
  assert.equal(await modeOf(join(stateRoot, "ben")), 0o700);
  assert.deepEqual(sent, [
    { v: 1, type: "mirror.since", seq: 0, epoch: null, mirror: "ben" },
  ]);
  mirrors.serverWrote("ben", {
    v: 1,
    type: "file.update",
    seq: 1,
    path: "Plan.md",
    content: "# Plan\n",
    version: 1,
    mirror: "ben",
  });
  mirrors.serverWrote("ben", {
    v: 1,
    type: "mirror.caughtUp",
    seq: 1,
    epoch,
    paths: ["Plan.md"],
    mirror: "ben",
  });
  await ben.ready();
  assert.ok((await readdir(join(root, "ben"))).includes("Plan.md"));

  await mirrors.drop("ben");
  assert.deepEqual(await readdir(root), []);
  assert.deepEqual(await readdir(stateRoot), []);
});

test("mirrors left on disk reopen at start, and names that are not plain ids are refused", async () => {
  const sent: RuntimeToServerMessage[] = [];
  const first = await people(sent);
  await first.mirrors.open("ben");
  await first.mirrors.close();
  const again = new PersonMirrors({
    root: first.root,
    stateRoot: first.stateRoot,
    open: (userId, folder, stateFolder) =>
      Mirror.open({
        folder,
        stateFolder,
        send: (message) => sent.push(withMirror(message, userId)),
        fetchFile: () => Promise.reject(new Error("no fetching here")),
        uploadFile: (path) => Promise.resolve(path),
      }),
  });
  after(() => again.close());
  sent.length = 0;
  await again.restore();
  assert.deepEqual(sent, [
    { v: 1, type: "mirror.since", seq: 0, epoch: null, mirror: "ben" },
  ]);
  for (const name of ["..", "../ana", "a/b", "bases", ""]) {
    await assert.rejects(again.open(name), /not a person/);
  }
});
