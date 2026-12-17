import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { test } from "node:test";
import { makeWorkspace, readText } from "../testing/workspaceFolder";
import {
  prepareWorkspaceFolder,
  statePath,
} from "../workspace/workspaceFolder";
import { StateFiles } from "./stateFiles";

test("the seen mentions file is ignored by git and put back when something removes it", async () => {
  const folder = await makeWorkspace({ "Plan.md": "Plan\n" });
  await prepareWorkspaceFolder(folder);
  const ignored = await readText(folder, statePath("", ".gitignore"));
  assert.ok(ignored.split("\n").includes("mentions.json"), ignored);
  const state = await StateFiles.load(folder);
  await state.write("mentions.json", '{"page":{"m1":1}}\n');
  await rm(state.path("mentions.json"));
  await state.changed("mentions.json", true);
  assert.equal(await state.read("mentions.json"), '{"page":{"m1":1}}\n');
});
