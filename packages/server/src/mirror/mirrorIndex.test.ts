import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { StateFiles } from "../disk/stateFiles";
import { MirrorIndex } from "./mirrorIndex";

test("a file the server just wrote is not reported gone before a scan of the tree has seen it", async () => {
  const folder = await mkdtemp(join(tmpdir(), "conotes-index-"));
  after(() => rm(folder, { recursive: true, force: true }));
  const index = await MirrorIndex.open(folder, await StateFiles.load(folder));
  const page = "---\nid: 4a7a4c1e-2f6b-4d3a-9c1e-5b6d7e8f9a0b\n---\n";
  index.wrote("Untitled.md", page);
  await writeFile(join(folder, "Untitled.md"), page);
  assert.deepEqual(await index.refresh([]), []);
  assert.deepEqual(await index.refresh(["Untitled.md"]), []);
  await rm(join(folder, "Untitled.md"));
  assert.deepEqual(await index.refresh([]), ["Untitled.md"]);
  index.wrote("Later.md", page);
  assert.deepEqual(await index.refresh([]), ["Later.md"]);
});
