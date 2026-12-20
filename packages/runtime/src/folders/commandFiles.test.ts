import assert from "node:assert/strict";
import { test } from "node:test";
import { canRunCommands } from "./commandFiles";

test("OpenCode configs and the file that makes a folder a git repository can run commands, however a disk spells them", () => {
  for (const path of [
    "opencode.json",
    "opencode.jsonc",
    "OpenCode.JSON",
    "opencode.j\u017fon",
    "opencode.json.",
    "opencode.json::$DATA",
    "docs/opencode.json",
    "docs\\opencode.json",
    "HEAD",
    "docs/head",
  ]) {
    assert.equal(canRunCommands(path), true, path);
  }
});

test("other files cannot, even inside a folder with such a name", () => {
  for (const path of [
    "data.json",
    "my-opencode.json",
    "HEAD.md",
    "Head/Plan.md",
    "examples/opencode.json/README.md",
  ]) {
    assert.equal(canRunCommands(path), false, path);
  }
});
