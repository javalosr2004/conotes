import assert from "node:assert/strict";
import { test } from "node:test";
import { serverMayWrite } from "./mirrorPaths";

test("a server may write pages, files, ignore files and the state it shares", () => {
  for (const path of [
    "Plan.md",
    "docs/data.json",
    "examples/opencode.json/README.md",
    "C:notes.txt",
    ".gitignore",
    ".conotesignore",
    ".conotes/workspace.json",
    ".conotes/order.json",
    ".conotes/threads/6f1c.json",
    ".conotes/chats/6f1c.jsonl",
  ]) {
    assert.equal(serverMayWrite(path, "darwin"), true, path);
  }
});

test("a server may not write hidden files, at any depth or spelling", () => {
  for (const path of [
    ".claude/settings.json",
    ".Claude/settings.json",
    ".mcp.json",
    ".git/config",
    ".env",
    "docs/.claude/settings.json",
    "docs/.gitignore",
    ".gitignore/hooks",
    ".GITIGNORE",
  ]) {
    assert.equal(serverMayWrite(path), false, path);
  }
});

test("a server may not write state it does not share", () => {
  for (const path of [
    ".conotes",
    ".conotes/threads",
    ".conotes/lock",
    ".conotes/.gitignore",
    ".conotes/jobs/Nightly.md",
    ".conotes/log/6f1c.jsonl",
    ".conotes/chats/.claude/settings.json",
    ".CONOTES/workspace.json",
    "docs/.conotes/workspace.json",
  ]) {
    assert.equal(serverMayWrite(path), false, path);
  }
});

test("a server may not write files that make an agent or git run commands", () => {
  for (const path of ["opencode.json", "docs/opencode.jsonc", "HEAD"]) {
    assert.equal(serverMayWrite(path), false, path);
  }
});

test("on Windows a server may not use names the disk opens as another file", () => {
  for (const path of [
    "C:.mcp.json",
    "C:opencode.json",
    "opencode.json.",
    "CLAUDE~1/settings.json",
    "MCP~1.JSO",
    ".conotes/threads/C:Plan.json",
  ]) {
    assert.equal(serverMayWrite(path, "win32"), false, path);
  }
  for (const path of ["Plan.md", "docs/a~b.txt", ".conotes/order.json"]) {
    assert.equal(serverMayWrite(path, "win32"), true, path);
  }
});
