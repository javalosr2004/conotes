import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { changedFiles, fingerprints } from "./fixturesUnchanged.mjs";

test("names every fixture file a run changed, added or removed, hidden ones included", async () => {
  const folder = await mkdtemp(join(tmpdir(), "conotes-fixtures-"));
  after(() => rm(folder, { recursive: true, force: true }));
  await mkdir(join(folder, "embeds", ".conotes"), { recursive: true });
  await writeFile(join(folder, "embeds", "Sketches.md"), "Notes\n");
  await writeFile(join(folder, "embeds", "Kept.md"), "Kept\n");
  const before = fingerprints([folder]);
  assert.deepEqual(changedFiles(before, fingerprints([folder])), []);
  await writeFile(
    join(folder, "embeds", "Sketches.md"),
    "---\nid: 1\n---\nNotes\n",
  );
  await writeFile(join(folder, "embeds", ".conotes", "workspace.json"), "{}");
  const changed = changedFiles(before, fingerprints([folder]));
  assert.equal(changed.length, 2);
  assert.ok(changed[0]?.endsWith(join("embeds", ".conotes", "workspace.json")));
  assert.ok(changed[1]?.endsWith(join("embeds", "Sketches.md")));
});
