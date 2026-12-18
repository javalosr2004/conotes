import assert from "node:assert/strict";
import { test } from "node:test";
import { nodeVersionProblem } from "./nodeVersion";

test("CoNotes names the Node.js it needs when started on an older one", () => {
  assert.equal(
    nodeVersionProblem("24.21.0"),
    "CoNotes needs Node.js 24.22 or newer; this is 24.21.0",
  );
  assert.equal(
    nodeVersionProblem("22.23.2"),
    "CoNotes needs Node.js 24.22 or newer; this is 22.23.2",
  );
  for (const recent of ["24.22.0", "24.24.0", "26.0.0"]) {
    assert.equal(nodeVersionProblem(recent), null, recent);
  }
});
