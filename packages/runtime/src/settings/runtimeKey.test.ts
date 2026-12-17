import assert from "node:assert/strict";
import { chmod, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { temporaryFolder } from "../testing/runtimeHarness";
import { localKeyPair } from "./runtimeKey";

async function keyFile(): Promise<{ home: string; path: string }> {
  const home = await temporaryFolder("conotes-key-home-");
  await localKeyPair(home);
  return { home, path: join(home, ".conotes", "runtime-key.json") };
}

test("an unreadable key file stops the runtime instead of being replaced", async () => {
  const { home, path } = await keyFile();
  const before = await readFile(path, "utf8");
  await chmod(path, 0o000);
  try {
    await assert.rejects(localKeyPair(home), /runtime-key\.json/);
  } finally {
    await chmod(path, 0o600);
  }
  assert.equal(await readFile(path, "utf8"), before);
});

test("a corrupt key file names the file in its error", async () => {
  const { home, path } = await keyFile();
  await writeFile(path, "{not json");
  await assert.rejects(localKeyPair(home), /runtime-key\.json/);
});

test("a key file others can read is made owner-only when it is read", async () => {
  const { home, path } = await keyFile();
  const first = await localKeyPair(home);
  await chmod(path, 0o644);
  assert.deepEqual(await localKeyPair(home), first);
  assert.equal((await stat(path)).mode & 0o777, 0o600);
});
