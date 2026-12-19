import assert from "node:assert/strict";
import { rename, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { makeWorkspace } from "../testing/workspaceFolder";
import { cachedText } from "./scanTree";
import type { FileCache } from "./scanTree";

test("a file replaced within one clock tick by one as long is read again", async () => {
  const folder = await makeWorkspace({ "Plan.md": "old\n" });
  const tick = new Date(1_700_000_000_000);
  const path = join(folder, "Plan.md");
  const next = join(folder, "next.tmp");
  await utimes(path, tick, tick);
  const cache: FileCache = new Map();
  const first = await cachedText(folder, "Plan.md", cache);
  assert.equal(await cachedText(folder, "Plan.md", cache), first);
  await writeFile(next, "new\n");
  await utimes(next, tick, tick);
  await rename(next, path);
  assert.equal((await cachedText(folder, "Plan.md", cache)).text, "new\n");
});
