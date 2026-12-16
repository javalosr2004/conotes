import assert from "node:assert/strict";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { RuntimeToServerMessage } from "@conotes/protocol";
import { watchFolder } from "./watchFolder";

const id = "4a7a4c1e-2f6b-4d3a-9c1e-5b6d7e8f9a0b";

async function until(check: () => boolean): Promise<void> {
  const deadline = Date.now() + 3000;
  while (!check()) {
    if (Date.now() > deadline) throw new Error("Timed out");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

test("the watcher reports changes, moves and removals but not the server's writes", async () => {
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
  await new Promise((resolve) => setTimeout(resolve, 150));
  await watcher.settled();
  assert.deepEqual(messages, []);

  await writeFile(join(folder, "Plan.md"), `${serverCopy}\nAgent line\n`);
  await until(() => messages.length === 1);
  assert.deepEqual(messages.splice(0), [
    {
      v: 1,
      type: "file.changed",
      path: "Plan.md",
      baseVersion: 7,
      content: `${serverCopy}\nAgent line\n`,
    },
  ]);

  await mkdir(join(folder, "Archive"));
  await rename(join(folder, "Plan.md"), join(folder, "Archive", "Plan.md"));
  await until(() => messages.length >= 1);
  await watcher.settled();
  assert.deepEqual(messages.splice(0), [
    { v: 1, type: "file.moved", from: "Plan.md", to: "Archive/Plan.md" },
  ]);

  await rm(join(folder, "Archive"), { recursive: true });
  await until(() => messages.length >= 1);
  assert.deepEqual(messages.splice(0), [
    { v: 1, type: "file.removed", path: "Archive/Plan.md" },
  ]);
});
