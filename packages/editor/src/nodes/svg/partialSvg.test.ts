import assert from "node:assert/strict";
import { test } from "node:test";
import { repairPartialSvg } from "./partialSvg";

test("a partial drawing is cut back to its last whole tag and closed", () => {
  assert.equal(repairPartialSvg("<sv"), null);
  assert.equal(
    repairPartialSvg('<svg viewBox="0 0 10 10"><g><rect width="4"/><circ'),
    '<svg viewBox="0 0 10 10"><g><rect width="4"/></g></svg>',
  );
  assert.equal(
    repairPartialSvg('Here: <svg viewBox="0 0 4 4"><text x="1">Hi'),
    '<svg viewBox="0 0 4 4"><text x="1">Hi</text></svg>',
  );
  const whole = '<svg viewBox="0 0 1 1"><path d="M0 0"/></svg>';
  assert.equal(repairPartialSvg(whole), whole);
});
