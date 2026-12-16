import assert from "node:assert/strict";
import { test } from "node:test";
import { isStatePath } from "./statePath";

test("the state folder is found whatever the case, dots or separators", () => {
  for (const path of [
    ".conotes",
    ".conotes/key",
    ".CONOTES/key",
    ".Conotes/chats/a.jsonl",
    "./.conotes/key",
    "Notes/../.conotes/key",
    ".conotes\\key",
    "/.conotes/key",
  ]) {
    assert.equal(isStatePath(path), true, path);
  }
});

test("other paths, nested state folders included, are not the state folder", () => {
  for (const path of [
    "Roadmap.md",
    ".conotesx/key",
    "Notes/.conotes/key",
    ".conotes../key",
    "conotes/key",
  ]) {
    assert.equal(isStatePath(path), false, path);
  }
});
