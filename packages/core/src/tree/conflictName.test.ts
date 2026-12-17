import assert from "node:assert/strict";
import { test } from "node:test";
import { conflictName } from "./conflictName";

test("a conflict copy keeps its folder and extension and counts up from the second", () => {
  assert.equal(conflictName("notes.txt", 1), "notes (conflict).txt");
  assert.equal(
    conflictName("a/b.c/data.tar.gz", 2),
    "a/b.c/data.tar (conflict 2).gz",
  );
  assert.equal(conflictName("a.b/Makefile", 1), "a.b/Makefile (conflict)");
  assert.equal(conflictName(".bashrc", 3), ".bashrc (conflict 3)");
});
