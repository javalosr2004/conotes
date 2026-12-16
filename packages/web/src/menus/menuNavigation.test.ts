import assert from "node:assert/strict";
import { test } from "node:test";
import { firstEnabled, stepIndex } from "./menuNavigation";

const disabled = [true, false, true, false, false, true];

test("arrow keys skip disabled items and wrap around", () => {
  assert.equal(stepIndex(disabled, 1, "ArrowDown"), 3);
  assert.equal(stepIndex(disabled, 4, "ArrowDown"), 1);
  assert.equal(stepIndex(disabled, 3, "ArrowUp"), 1);
  assert.equal(stepIndex(disabled, 1, "ArrowUp"), 4);
});

test("Home and End go to the first and last enabled items", () => {
  assert.equal(stepIndex(disabled, 3, "Home"), 1);
  assert.equal(stepIndex(disabled, 1, "End"), 4);
});

test("with nothing active, down starts at the top and up at the bottom", () => {
  assert.equal(stepIndex(disabled, -1, "ArrowDown"), 1);
  assert.equal(stepIndex(disabled, -1, "ArrowUp"), 4);
  assert.equal(firstEnabled(disabled), 1);
});

test("a menu with every item disabled has no active item", () => {
  assert.equal(stepIndex([true, true], 0, "ArrowDown"), -1);
  assert.equal(stepIndex([], -1, "End"), -1);
});
