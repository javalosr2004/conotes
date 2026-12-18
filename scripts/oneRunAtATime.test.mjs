import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { after, test } from "node:test";
import { releaseLock, takeLock } from "./oneRunAtATime.mjs";

async function lockIn() {
  const folder = await mkdtemp(join(tmpdir(), "conotes-run-lock-"));
  after(() => rm(folder, { recursive: true, force: true }));
  return join(folder, "nested", "heavy-run.lock");
}

test("a second run waits for the first, saying who holds the lock, and goes once it is released", async () => {
  const path = await lockIn();
  await takeLock(path, "pnpm e2e");
  const said = [];
  let second = false;
  const waiting = takeLock(path, "pnpm test", {
    pollMs: 10,
    say: (text) => said.push(text),
  }).then(() => {
    second = true;
  });
  await sleep(60);
  assert.equal(second, false);
  assert.deepEqual(said, [
    `Waiting for another test run to finish (pid ${String(process.pid)}: pnpm e2e)`,
  ]);
  releaseLock(path);
  await waiting;
  assert.equal(second, true);
  assert.equal(JSON.parse(await readFile(path, "utf8")).command, "pnpm test");
  releaseLock(path);
});

test("a lock left by a run that died is taken over", async () => {
  const path = await lockIn();
  await takeLock(path, "first");
  releaseLock(path);
  const gone = spawnSync(process.execPath, ["-e", ""]).pid;
  await writeFile(path, JSON.stringify({ pid: gone, command: "crashed" }));
  await takeLock(path, "next", { pollMs: 10 });
  assert.equal(JSON.parse(await readFile(path, "utf8")).pid, process.pid);
  releaseLock(path);
});
