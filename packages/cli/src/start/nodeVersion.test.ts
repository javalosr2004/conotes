import assert from "node:assert/strict";
import { test } from "node:test";
import { nodeVersionProblem } from "./nodeVersion";

test("CoNotes names the Node.js it needs when started on an older one", () => {
  assert.equal(
    nodeVersionProblem("22.12.0"),
    "CoNotes needs Node.js 22.13 or newer; this is 22.12.0",
  );
  assert.equal(
    nodeVersionProblem("20.19.5"),
    "CoNotes needs Node.js 22.13 or newer; this is 20.19.5",
  );
  for (const recent of ["22.13.0", "22.23.2", "24.1.0", "26.0.0"]) {
    assert.equal(nodeVersionProblem(recent), null, recent);
  }
});
