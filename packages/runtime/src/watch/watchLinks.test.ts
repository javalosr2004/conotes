import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, realpath, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { whileSwapping } from "@conotes/disk";
import type { RuntimeToServerMessage } from "@conotes/protocol";
import { Mirror } from "../mirror/mirror";
import { temporaryFolder } from "../testing/runtimeHarness";
import { readForSync } from "./folderState";
import { watchFolder } from "./watchFolder";

const links = { skip: process.platform === "win32" };
const secret = "PRIVATE KEY";

async function folderBesideSecrets() {
  const home = await realpath(await temporaryFolder("conotes-links-"));
  const folder = join(home, "Notes");
  const outside = join(home, ".ssh");
  await mkdir(join(folder, "docs"), { recursive: true });
  await mkdir(outside);
  await writeFile(join(folder, "docs", "key.md"), "inside\n");
  await writeFile(join(outside, "key.md"), `${secret}\n`);
  await writeFile(
    join(outside, "key.bin"),
    Buffer.concat([Buffer.from([0, 1]), Buffer.from(secret)]),
  );
  return { folder, outside };
}

function leaked(messages: readonly unknown[]): unknown[] {
  return messages.filter((message) => JSON.stringify(message).includes(secret));
}

async function linkEverything(folder: string, outside: string, tag: string) {
  await symlink(join(outside, "key.md"), join(folder, `${tag}.md`));
  await symlink(join(outside, "key.bin"), join(folder, `${tag}.bin`));
  await symlink(outside, join(folder, `${tag}-folder`));
}

test(
  "a link to a file or folder outside is never read, in the scan or from an event",
  links,
  async () => {
    const { folder, outside } = await folderBesideSecrets();
    await linkEverything(folder, outside, "before");
    const messages: RuntimeToServerMessage[] = [];
    const watcher = await watchFolder(folder, (m) => messages.push(m), 20);
    await linkEverything(folder, outside, "after");
    await writeFile(join(folder, "Plan.md"), "plan\n");
    await watcher.settled();
    watcher.close();
    assert.deepEqual(leaked(messages), []);
    assert.deepEqual(
      messages.map((message) => ("path" in message ? message.path : "")),
      ["Plan.md"],
    );
    for (const path of ["before.md", "after.bin", "before-folder/key.md"]) {
      assert.equal(await readForSync(folder, path), null, path);
    }
  },
);

test("a mirror never uploads or reports a linked file", links, async () => {
  const { folder, outside } = await folderBesideSecrets();
  const home = join(folder, "..");
  const sent: RuntimeToServerMessage[] = [];
  const uploaded: Buffer[] = [];
  await linkEverything(folder, outside, "before");
  const mirror = await Mirror.open({
    folder,
    stateFolder: join(home, "state"),
    send: (message) => sent.push(message),
    fetchFile: () => Promise.reject(new Error("no fetching here")),
    uploadFile: (path, bytes) => {
      uploaded.push(bytes);
      return Promise.resolve(path);
    },
    settleMs: 20,
  });
  mirror.connected();
  mirror.serverWrote({
    v: 1,
    type: "mirror.caughtUp",
    seq: 0,
    epoch: "1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
    paths: [],
  });
  await mirror.ready();
  await linkEverything(folder, outside, "after");
  await mirror.settled();
  await new Promise((resolve) => setTimeout(resolve, 400));
  mirror.close();
  assert.deepEqual(leaked(sent), []);
  assert.deepEqual(leaked(uploaded.map((bytes) => bytes.toString())), []);
});

test(
  "reads and a scan racing a folder swapped for a link leak nothing",
  links,
  async () => {
    const { folder, outside } = await folderBesideSecrets();
    const messages: RuntimeToServerMessage[] = [];
    const reads: unknown[] = [];
    await whileSwapping(join(folder, "docs"), outside, async () => {
      reads.push(await readForSync(folder, "docs/key.md"));
      reads.push(await readForSync(folder, "docs/key.bin"));
      const watcher = await watchFolder(folder, (m) => messages.push(m), 5);
      await watcher.settled();
      watcher.close();
    });
    assert.deepEqual(leaked(reads), []);
    assert.deepEqual(leaked(messages), []);
  },
);

test("CoNotes temp files are never reported, wherever they are staged", async () => {
  const { folder } = await folderBesideSecrets();
  const temp = (where: string) =>
    join(folder, where, `.conotes-${randomUUID()}.tmp`);
  await writeFile(join(folder, ".gitignore"), "!*.tmp\n!.conotes-*\n");
  await writeFile(temp("docs"), "before\n");
  const messages: RuntimeToServerMessage[] = [];
  const watcher = await watchFolder(folder, (m) => messages.push(m), 20);
  for (const where of ["", "docs", ".conotes/tmp"]) {
    await writeFile(temp(where), "staged\n");
  }
  await writeFile(join(folder, "Plan.md"), "plan\n");
  await watcher.settled();
  watcher.close();
  assert.deepEqual(
    messages.map((message) => ("path" in message ? message.path : "")),
    ["Plan.md"],
  );
});
