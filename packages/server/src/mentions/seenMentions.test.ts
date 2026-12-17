import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { seenMentionsFileSchema } from "@conotes/protocol";
import { StateFiles } from "../disk/stateFiles";
import { eventually, makeWorkspace } from "../testing/workspaceFolder";
import { prepareWorkspaceFolder } from "../workspace/workspaceFolder";
import { SeenMentions } from "./seenMentions";

const pageId = randomUUID();

function ids(from: number, count: number): string[] {
  return Array.from(
    { length: count },
    (_, index) => `m${String(from + index)}`,
  );
}

async function stateOf(): Promise<StateFiles> {
  const folder = await makeWorkspace({});
  await prepareWorkspaceFolder(folder);
  return StateFiles.load(folder);
}

async function seenFile(state: StateFiles): Promise<Record<string, number>> {
  const text = (await state.read("mentions.json")) ?? "{}";
  return seenMentionsFileSchema.parse(JSON.parse(text))[pageId] ?? {};
}

test("a page keeps only its newest 2000 seen mentions", async () => {
  const state = await stateOf();
  let clock = 1_000;
  const seen = new SeenMentions(state, () => clock);
  for (let batch = 0; batch < 5; batch += 1) {
    clock += 1;
    assert.equal(seen.see(pageId, ids(batch * 500, 500)).length, 500);
  }
  clock += 1;
  assert.deepEqual(seen.see(pageId, ["m400", "m2499"]), ["m400"]);
  const kept = await eventually(async () => {
    const file = await seenFile(state);
    return "m400" in file && "m2499" in file ? file : null;
  });
  assert.equal(Object.keys(kept).length, 2000);
  assert.ok("m2499" in kept && "m501" in kept);
  assert.ok(!("m0" in kept) && !("m500" in kept));
});

test("a seen mentions file past the cap loads its newest 2000", async () => {
  const state = await stateOf();
  const many = Object.fromEntries(
    ids(0, 2500).map((id, index) => [id, 1_000 + index]),
  );
  await state.write("mentions.json", JSON.stringify({ [pageId]: many }));
  const seen = new SeenMentions(state, () => 5_000);
  await seen.load();
  assert.deepEqual(seen.see(pageId, ["m499", "m500"]), ["m499"]);
  await eventually(async () => (await seenFile(state)).m499 === 5_000);
});
