import assert from "node:assert/strict";
import { test } from "node:test";
import { quotedText } from "./quotedText";

test("quoted text stays on one line and cannot close its own quotes", () => {
  assert.equal(
    quotedText(' Ticks"\n\n- A fenced\u2028x\u0085\\ block '),
    String.raw`"Ticks\" - A fenced x \\ block"`,
  );
});
